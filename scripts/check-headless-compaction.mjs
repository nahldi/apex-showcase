#!/usr/bin/env node
                                                                              
                                                                               
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
const snapshot = {
  chat: read('src/components/ChatPane.tsx'),
  pkg: read('package.json'),
};

function section(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  return from >= 0 && to > from ? source.slice(from, to + end.length) : '';
}

function validate(s) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };

  need(/"check:headless-compaction":\s*"node scripts\/check-headless-compaction\.mjs"/.test(s.pkg),
    'package.json must register check:headless-compaction');

  need(/const mountedCompactionSessions = new Map<string, Map<symbol, boolean>>\(\);/.test(s.chat)
    && /function registerMountedCompactionSession\(/.test(s.chat)
    && /function unregisterMountedCompactionSession\(/.test(s.chat)
    && /function mountedCompactionOwner\(/.test(s.chat),
    'a module-level mounted-session owner registry must exist');
  need(/registerMountedCompactionSession\(targetId, compactionPaneTokenRef\.current, isPrimaryCommandPane\)/.test(s.chat)
    && /unregisterMountedCompactionSession\(targetId, compactionPaneTokenRef\.current\)/.test(s.chat),
    'every ChatPane must register and unregister its mounted target session');

  const executor = section(s.chat, 'async function onCompact', 'function onStop');
  need(executor.length > 0, 'compaction executor section must exist');
  need(/const targetId = detail\?\.sessionId;/.test(executor)
    && /useSessions\.getState\(\)\.sessions\.find\(\(candidate\) => candidate\.id === targetId\)/.test(executor),
    'targeted compaction must resolve the target session from the store');
  need(/const owner = mountedCompactionOwner\(targetId\);/.test(executor)
    && /if \(owner !== compactionPaneTokenRef\.current\) return;/.test(executor)
    && /else if \(!isPrimaryCommandPaneRef\.current\) return;/.test(executor),
    'a mounted owner must win and only the primary pane may fall back for headless targets');
  const preflight = executor.slice(
    executor.indexOf("const reason: 'auto' | 'manual'"),
    executor.indexOf('if (usesPaneCompactingFlag && compactingRef.current)'),
  );
  need(/if \(isSessionTurnLive\(s\.id\)\)[\s\S]{0,180}queueCompaction\(s\.id, reason\)/.test(preflight),
    'foreign and local targets must share the live-turn queue guard');
  need(/const usesPaneCompactingFlag = paneSession\?\.id === s\.id;/.test(executor)
    && /if \(usesPaneCompactingFlag && compactingRef\.current\) return;/.test(executor),
    'the pane-level compacting flag must gate only the pane own session');
  need(/window\.api\.openai\.compactSessionThread\(\{ sessionId: s\.id \}\)/.test(executor)
    && /window\.api\.claude\.chat\(\{[\s\S]{0,900}sessionId: s\.id/.test(executor),
    'both provider compaction paths must stay session-scoped');

  const supervisor = section(
    s.chat,
    '// HEADLESS_COMPACTION_SUPERVISOR_START',
    '// HEADLESS_COMPACTION_SUPERVISOR_END',
  );
  need(supervisor.length > 0, 'headless compaction supervisor section must exist');
  need(/useSessions\.subscribe\(/.test(supervisor)
    && /for \(const candidate of useSessions\.getState\(\)\.sessions\)/.test(supervisor),
    'the primary pane supervisor must subscribe to and iterate all stored sessions');
  need(/contextUsageForSession\(candidate\)/.test(supervisor)
    && /autoCompactThreshold/.test(supervisor)
    && /autoCompactDisabled/.test(supervisor)
    && /durableRatio >= threshold \|\| peakRatio >= 0\.97/.test(supervisor),
    'every session must use the shared threshold and near-ceiling context computation');
  need(/new CustomEvent\('cab:compact-current',[\s\S]{0,180}reason: 'auto', sessionId: candidate\.id/.test(supervisor),
    'the supervisor must dispatch a targeted auto-compaction per qualifying session');
  need(/lastAutoCompactCountRef = useRef\(new Map<string, number>\(\)\)/.test(s.chat),
    'auto-compaction dedupe must be keyed by session id');

  return failures;
}

const failures = validate(snapshot);
if (failures.length) {
  console.error('check-headless-compaction: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}

const mutations = [
  {
    name: 'foreign store resolution',
    apply: (s) => ({
      ...s,
      chat: s.chat.replace(
        'useSessions.getState().sessions.find((candidate) => candidate.id === targetId)',
        'undefined',
      ),
    }),
  },
  {
    name: 'foreign live-turn guard',
    apply: (s) => {
      const start = s.chat.indexOf('async function onCompact');
      const end = s.chat.indexOf('function onStop', start);
      const executor = s.chat.slice(start, end);
      const mutated = executor.replace('if (isSessionTurnLive(s.id))', 'if (false)');
      return { ...s, chat: s.chat.slice(0, start) + mutated + s.chat.slice(end) };
    },
  },
  {
    name: 'mounted owner precedence',
    apply: (s) => ({
      ...s,
      chat: s.chat.replace(
        'const owner = mountedCompactionOwner(targetId);',
        'const owner = undefined;',
      ),
    }),
  },
];

let caught = 0;
for (const mutation of mutations) {
  const mutant = mutation.apply(snapshot);
  if (mutant.chat === snapshot.chat && mutant.pkg === snapshot.pkg) {
    throw new Error('mutation target missing: ' + mutation.name);
  }
  if (validate(mutant).length === 0) {
    throw new Error('mutation survived: ' + mutation.name);
  }
  caught += 1;
}

console.log(`check-headless-compaction: PASS (store-wide supervisor, mounted-owner precedence, live-turn safety; mutations ${caught}/${mutations.length} caught)`);
