                                                                                   
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
let failures = 0;
const fail = (message) => { console.error('check-bgtab-reap: FAIL - ' + message); failures++; };
const need = (re, message) => { if (!re.test(main)) fail(message); };

need(/const AGENT_BG_TAB_ORPHAN_TTL_MS\s*=\s*15\s*\*\s*60_000/, 'agent tab orphan TTL must be 15 minutes');
need(/function reapTerminatedAgentTabs\(now = Date\.now\(\)\): number/, 'terminated-agent tab sweep must exist');
const sweepMatch = main.match(/function reapTerminatedAgentTabs\(now = Date\.now\(\)\): number \{[\s\S]*?\n\}/);
const sweep = sweepMatch?.[0] || '';
if (!sweep) fail('could not isolate terminated-agent tab sweep');
if (!/tab\.openedByAgentId/.test(sweep)) fail('sweep must only consider agent-owned tabs');
if (!/subagentAborts\.has\(ownerId\)/.test(sweep)) fail('sweep must preserve physically live agent owners');
if (!/subagentJobs\.get\(ownerId\)/.test(sweep)) fail('sweep must inspect owner job state');
if (!/job\.status !== 'running'/.test(sweep)) fail('sweep must identify terminal owners');
if (!/now - tab\.createdAt > AGENT_BG_TAB_ORPHAN_TTL_MS/.test(sweep)) fail('sweep must catch past-TTL orphans');
if (!/tab\.win\.destroy\(\)/.test(sweep)) fail('sweep must destroy leaked hidden windows');

need(/function reapOrphanedSessionResources\(\)[\s\S]{0,900}reapTerminatedAgentTabs\(now\)/, 'periodic orphan reaper must invoke the agent-tab sweep');
need(/function scheduleAgentTabCleanupForAgent\(agentId: string,[\s\S]{0,500}scheduleAgentTabCleanup\(slotKey, agentId/, 'all-slot terminal cleanup scheduler must exist');
need(/function reapWorkerProcessResources\(agentId: string\)[\s\S]{0,1400}scheduleAgentTabCleanupForAgent\(agentId, 120_000\)/, 'shared worker terminal reaper must schedule tab cleanup');
need(/function scheduleAgentTabCleanup\([\s\S]{0,700}subagentAborts\.has\(agentId\)[\s\S]{0,300}scheduleAgentTabCleanup\(slotKey, agentId, delayMs\)/, 'delayed cleanup must defer while the physical agent is still live');
const mirrorStart = main.indexOf('function scheduleBgTabsMirror(');
const mirrorEnd = main.indexOf('/** Destroy a finished sub-agent', mirrorStart);
const mirror = main.slice(mirrorStart, mirrorEnd);
if (!/const snap = slot \? bgTabsSnapshot\(slot\) : \{ tabs: \[\], activeIndex: 0 \}/.test(mirror)) fail('mirror must synthesize an authoritative empty snapshot after the slot is deleted');
if (/if \(!slot\) return|if \(!snap\.tabs\.length\) return/.test(mirror)) fail('mirror must not suppress empty tab snapshots');
if (!/tabs: agentTabs, activeIndex: snap\.activeIndex/.test(mirror)) fail('mirror must send only agent-owned tabs, including an empty set');

if (failures) process.exit(1);
console.log('check-bgtab-reap: OK');
