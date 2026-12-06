                                                                           
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function audit(s) {
  const failures = [];
  const need = (ok, msg) => { if (!ok) failures.push(msg); };

  need(/mobilePortal\?\.notifySessionsChanged\(\)/.test(s.main),
    'successful store:set notifies the mobile relay');
  need(/updatedAt:\s*s\.lastActivityAt\s*\|\|\s*s\.updatedAt/.test(s.app),
    'renderer session list uses lastActivityAt as the wire activity clock');
  need(/updatedAt:\s*s\.lastActivityAt\s*\|\|\s*s\.updatedAt/.test(s.main),
    'disk fallback session list uses lastActivityAt as the wire activity clock');

  need(/notifySessionsChanged\(\)/.test(s.portal), 'MobilePortal exposes notifySessionsChanged');
  need(/sessionListPushInFlight/.test(s.portal) && /sessionListPushQueued/.test(s.portal),
    'session-list pushes are single-flight and coalesced');
  need(/lastSessionListFingerprint/.test(s.portal) && /fingerprint === this\.lastSessionListFingerprint/.test(s.portal),
    'unchanged canonical lists are not resent');
  need(/t: 'sessions\.list\.result'[^\n]*sessions/.test(s.portal),
    'changed canonical session list is broadcast');
  need(/this\.pushSessionsListIfChanged/.test(s.portal),
    'notify path calls the fingerprinted broadcaster');
  const explicitList = s.portal.slice(s.portal.indexOf("case 'sessions.list':"), s.portal.indexOf("case 'roadmap.capabilities.get':"));
  need(/const sent = this\.reply\(f, 'sessions\.list\.result', \{ sessions \}\)/.test(explicitList)
      && /if \(sent\) this\.lastSessionListFingerprint/.test(explicitList),
    'an explicit canonical list advances its fingerprint only after a confirmed send');

  const updated = s.pwa.slice(s.pwa.indexOf("relay.on('session.updated'"), s.pwa.indexOf("relay.on('history.chunk'"));
  need(/if \(!s\) \{ relay\.send\('sessions\.list'\); return; \}/.test(updated),
    'an update for an unknown session immediately requests the canonical list');

  return failures;
}

const sources = {
  main: read('electron/main.ts'),
  portal: read('electron/mobilePortal.ts'),
  app: read('src/App.tsx'),
  pwa: read('mobile-portal/web/app.js'),
};
const failures = audit(sources);
if (failures.length) {
  console.error('check-mobile-sync-convergence: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}

const mutations = [
  ['dropping the store commit notification', { ...sources, main: sources.main.replace('mobilePortal?.notifySessionsChanged();', 'void 0;') }],
  ['using structural updatedAt on the renderer wire', { ...sources, app: sources.app.replace('updatedAt: s.lastActivityAt || s.updatedAt', 'updatedAt: s.updatedAt') }],
  ['removing fingerprint suppression', { ...sources, portal: sources.portal.replace('fingerprint === this.lastSessionListFingerprint', 'false') }],
  ['marking a dropped explicit list as delivered', { ...sources, portal: sources.portal.replace('if (sent) this.lastSessionListFingerprint = this.sessionListFingerprint(sessions);', 'this.lastSessionListFingerprint = this.sessionListFingerprint(sessions);') }],
  ['ignoring unknown session updates', { ...sources, pwa: sources.pwa.replace("if (!s) { relay.send('sessions.list'); return; }", 'if (!s) return;') }],
];
for (const [name, mutated] of mutations) {
  if (audit(mutated).length === 0) {
    console.error('check-mobile-sync-convergence: mutation escaped: ' + name);
    process.exit(1);
  }
  console.log('  ok - mutation rejected: ' + name);
}
console.log('check-mobile-sync-convergence: PASS (post-commit event + activity clock + coalesced fingerprinted canonical push + unknown-id self-heal).');
