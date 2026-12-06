import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');

const current = {
  portal: read('electron/mobilePortal.ts'),
  main: read('electron/main.ts'),
  app: read('mobile-portal/web/app.js'),
  css: read('mobile-portal/web/styles.css'),
};

function failures(source) {
  const out = [];
  const need = (condition, message) => { if (!condition) out.push(message); };

                                                                              
  need(/interface PortalClaudeAccountUsage[\s\S]*?provider: 'claude';[\s\S]*?freshness: 'fresh' \| 'stale' \| 'missing';[\s\S]*?windows:[\s\S]*?fetchedAt:[\s\S]*?retryAt:[\s\S]*?error\?:/.test(source.portal),
    'relay usage type must expose provider, windows, freshness, retry, and normalized error');
  need(/getClaudeAccountUsage\?: \(force\?: boolean\)/.test(source.portal)
    && /case 'usage\.accounts\.get':/.test(source.portal)
    && /t: 'usage\.accounts'/.test(source.portal),
    'relay must support requested and pushed all-account usage frames');
  need(/getClaudeAccountUsage: async \(force = false\) => \(await getClaudeAccountUsage\(undefined, force\)\)/.test(source.main)
    && /freshness: account\.stale \? 'stale'/.test(source.main),
    'main must reuse the isolated all-account usage service and preserve honest freshness');
  need(!/interface PortalClaudeAccountUsage[\s\S]{0,1200}(access[_-]?token|refresh[_-]?token|headers:)/i.test(source.portal),
    'relay usage contract must not expose credentials or raw headers');
need(/relay\.on\('usage\.accounts'/.test(source.app)
  && /relay\.send\('usage\.accounts\.get'/.test(source.app)
  && /relay\.send\('usage\.windows\.get'/.test(source.app)
  && /case 'usage\.windows\.get':/.test(source.portal)
	  && /const hasClaudeAccounts = groups\.some/.test(source.app)
	  && /providers\.forEach\(\(provider\)/.test(source.app)
	  && /state\.providers\s*=\s*\[[\s\S]*id: 'claude'[\s\S]*id: 'openai'[\s\S]*id: 'xai'[\s\S]*id: 'kimi'/.test(source.app)
	  && /function openUsageWindowsSheet\(\)/.test(source.app)
  && /usage-sheet/.test(source.css),
  'phone must request and reconcile provider and all-account usage without hiding unreported providers');

                                                                                           
  for (const frame of ['worker.stop', 'worker.message', 'worker.add']) {
    need(source.portal.includes(`case '${frame}':`), `relay must handle ${frame}`);
    need(source.app.includes(`sendWorkerControl('${frame}'`), `phone must send ${frame}`);
  }
  need(/validateRelaySession\(sid\)/.test(source.portal), 'worker controls must validate the parent session');
                                                                              
                                                                                
                                                                                
                                                                      
                                                              
  const ownershipParams = (source.main.match(/expectedParentSessionId\?: string,/g) || []).length;
  const ownershipNormalized = (source.main.match(/const parentId = String\(expectedParentSessionId \|\| ''\)\.trim\(\);/g) || []).length;
  const ownershipChecks = (source.main.match(/job\.parentSessionId !== parentId/g) || []).length;
  need(ownershipParams >= 2
    && ownershipChecks === ownershipParams
    && ownershipNormalized === ownershipParams
    && /stopSubagentWorker\([\s\S]*expectedParentSessionId/.test(source.main)
    && /messageSubagentWorker\([\s\S]*expectedParentSessionId/.test(source.main),
    `main must fail closed when a worker does not belong to the requested parent (params=${ownershipParams}, normalized=${ownershipNormalized}, checks=${ownershipChecks})`);
  need(/ipcMain\.handle\('workflow:kill-subagent'[\s\S]{0,180}stopSubagentWorker/.test(source.main)
    && /ipcMain\.handle\('workflow:steer-subagent'[\s\S]{0,180}messageSubagentWorker/.test(source.main),
    'desktop IPC and mobile must share the extracted worker implementations');
  need(/Mobile worker request:/.test(source.portal)
    && /this\.deps\.sendToSession\(sid, requestText, mode/.test(source.portal)
    && !/case 'worker\.add':[\s\S]{0,2200}(spawnSubagent|launchSubagentJob|runSubagent)/.test(source.portal),
    'worker.add must create a visible parent-session request, never bypass spawn policy');
  need(/['"]worker\.action\.result['"]/.test(source.portal)
    && /action\?: string;/.test(source.portal)
    && /provider\?: PortalProviderId;/.test(source.portal)
    && /accountId\?: string;/.test(source.portal)
    && /model\?: string;/.test(source.portal)
    && /quota\?:/.test(source.portal),
    'relay failures must carry typed action/provider/account/model/quota context');

                                                                        
  need(/lastActivityAt: job\.lastProgressAt \|\| job\.startedAt/.test(source.main)
    && /elapsedMs: Math\.max\(0, Date\.now\(\) - job\.startedAt\)/.test(source.main)
    && /controls: \{ stop: true, message: true \}/.test(source.main),
    'worker roster must carry compatible lifecycle timing and allowed controls');
			  need(/function phoneMotionPhase\(message, live\)[\s\S]{0,620}live && \(message\.thinking \|\| message\.thinkingStartedAt != null \|\| message\._thinkStart != null\)/.test(source.app)
			    && /function liquidGlassStatus\(phase, size = 'compact', staticFallback = false\)/.test(source.app)
			    && /function chatStateMark\(phase\) \{\s*return liquidGlassStatus\(phase, 'compact'\);\s*\}/.test(source.app)
			    && /const messagePhase = phoneMotionPhase\(m, liveThis\);/.test(source.app)
			    && !/node\.appendChild\(liquidGlassStatus\(messagePhase/.test(source.app)
			    && !/node\.appendChild\(chatStateMark\(userPhase\)/.test(source.app),
				    'phone optics must derive liquid status from authoritative live thought data without decorating message bubbles');
	  need(!/const streamingThis =/.test(source.app)
	    && /const liveThis = m\.role === 'assistant' && state\.streaming && m\._closed !== true;/.test(source.app)
	    && /const isTail = liveThis && i === lastTextIdx;/.test(source.app)
	    && /!renderedAnyText && liveThis && !\(m\.content \|\| ''\)\.trim\(\)/.test(source.app)
	    && /!renderedAnyText && !liveThis && !\(m\.content \|\| ''\)\.trim\(\)/.test(source.app),
	    'mid-turn steer must preserve the earlier live assistant independently of array position');
  need(/function openAgentsSheet\(\)/.test(source.app)
    && /function openWorkerPrompt\(worker, kind\)/.test(source.app)
    && /agents-sheet/.test(source.css),
    'worker inspect/add/message controls must live in focused agent sheets');

                                                                           
	  need(/min-height:\s*44px/.test(source.css), 'touch controls need 44px minimum targets');
		  need(/\.jump-latest-wrap\s*\{[\s\S]{0,420}flex:\s*0 0 0;[\s\S]{0,420}justify-content:\s*center;[\s\S]{0,420}pointer-events:\s*none;/.test(source.css)
		    && /\.jump-latest-wrap\.show\s*\{[\s\S]{0,120}height:\s*52px;/.test(source.css)
		    && /\.jump-latest\.show\s*\{[\s\S]{0,220}pointer-events:\s*auto;/.test(source.css),
		    'latest control must stay centered above the composer, 44px reachable, and never steal clicks while hidden');
  need(/data-motion-phase/.test(source.css)
    && /prefers-reduced-motion:\s*reduce/.test(source.css)
    && /prefers-reduced-transparency:\s*reduce/.test(source.css),
    'motion must remain causal and honor reduced motion/transparency');
  return out;
}

const problems = failures(current);
const mutants = [
  ['usage relay removed', 'portal', "case 'usage.accounts.get':", "case 'usage.accounts.disabled':"],
  ['worker stop removed', 'portal', "case 'worker.stop':", "case 'worker.stop.disabled':"],
  ['parent ownership bypassed', 'main', 'job.parentSessionId !== parentId', 'false'],
  ['parent ownership bypassed in every worker action', 'main', 'job.parentSessionId !== parentId', 'false'],
  ['parent id never normalized from the request', 'main', "const parentId = String(expectedParentSessionId || '').trim();", "const parentId = '';"],
                                                                            
                                                                                
  ['worker action added without an ownership check', 'main', 'expectedParentSessionId?: string,', 'expectedParentSessionId?: string,\n  expectedParentSessionId?: string,'],
  ['worker add bypassed parent request', 'portal', 'this.deps.sendToSession(sid, requestText, mode', 'Promise.resolve({ ok: true }) as any /*'],
  ['lifecycle activity removed', 'main', 'lastActivityAt: job.lastProgressAt || job.startedAt', 'lastActivityAt: undefined'],
  ['usage sheet listener removed', 'app', "relay.on('usage.accounts'", "relay.on('usage.accounts.disabled'"],
  ['usage request removed', 'app', "relay.send('usage.accounts.get'", "relay.send('usage.accounts.disabled'"],
  ['usage windows request removed', 'app', "relay.send('usage.windows.get'", "relay.send('usage.windows.disabled'"],
	  ['live thought authority removed', 'app', 'message.thinkingStartedAt != null', 'false'],
	  ['mid-steer liveness regressed', 'app', "const liveThis = m.role === 'assistant' && state.streaming && m._closed !== true;", 'const liveThis = state.streaming && m === state.messages[state.messages.length - 1];'],
  ['worker stop control removed', 'app', "sendWorkerControl('worker.stop'", "sendWorkerControl('worker.stop.disabled'"],
  ['touch target weakened', 'css', 'min-height: 44px', 'min-height: 43px'],
  ['reduced transparency removed', 'css', '@media (prefers-reduced-transparency: reduce)', '@media (prefers-reduced-transparency: no-preference)'],
];

if (!problems.length) {
  for (const [label, key, from, to] of mutants) {
    if (!current[key].includes(from)) {
      problems.push(`mutant anchor missing: ${label}`);
      continue;
    }
    const replaceEvery = new Set([
      'touch target weakened',
      'usage windows request removed',
      'lifecycle activity removed',
      'parent ownership bypassed in every worker action',
      'parent id never normalized from the request',
    ]);
    const changed = replaceEvery.has(label)
      ? current[key].split(from).join(to)
      : current[key].replace(from, to);
    const mutant = { ...current, [key]: changed };
    if (!failures(mutant).length) problems.push(`removal mutant survived: ${label}`);
  }
}

if (problems.length) {
  console.error('check-mobile-native-parity: FAIL');
  for (const problem of problems) console.error('  - ' + problem);
  process.exit(1);
}
console.log(`check-mobile-native-parity: PASS (R5-R8 source contract, ${mutants.length} mutants killed)`);
