#!/usr/bin/env node
   
                                                                            
                                                                          
  
                                                                         
                                                                      
                                                                          
                                                                          
                                                                           
                                                                           
                       
  
                                                                                      
   
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

const NOTIF_MODAL = 'src/components/NotificationsModal.tsx';
const SETTINGS = 'src/components/SettingsPage.tsx';
const TASKS_MODAL = 'src/components/BackgroundTasksModal.tsx';
const TITLE_BAR = 'src/components/TitleBar.tsx';

                                                                                  
function section(src, startMarker) {
  const i = src.indexOf(startMarker);
  if (i < 0) return '';
  const j = src.indexOf('\nfunction ', i + startMarker.length);
  return src.slice(i, j < 0 ? src.length : j);
}

const CHECKS = [
                                                                            
  {
    id: 'notif-modal-durable-history',
    file: NOTIF_MODAL,
    why: 'modal must load the durable log via window.api.notifications.list',
    assert: (s) => /window\.api\.notifications\s*\.?\s*list\s*\(|window\.api\.notifications\.list\(/.test(s),
    mutations: [
      (s) => s.replace(
        /window\.api\.notifications(\s*)\.(\s*list\s*\()/,
        'window.api.notificationsNOPE$1.$2',
      ),
    ],
  },
  {
    id: 'notif-modal-category-filter',
    file: NOTIF_MODAL,
    why: 'per-category filter chips (all five categories, toggle semantics, counts)',
    assert: (s) =>
      /'worker',\s*'update',\s*'error',\s*'mention',\s*'system'/.test(s) &&
      s.includes('catFilter') &&
      s.includes('catCounts') &&
      /aria-pressed=\{catFilter === 'all'\}/.test(s) &&
      /aria-pressed=\{on\}/.test(s),
    mutations: [
      (s) => s.replace("'worker', 'update', 'error', 'mention', 'system'", "'worker', 'update', 'error', 'system'"),
      (s) => s.replaceAll('aria-pressed={on}', ''),
      (s) => s.replaceAll('catCounts', 'czzCounts'),
    ],
  },
  {
    id: 'notif-modal-category-badge',
    file: NOTIF_MODAL,
    why: 'every row shows a visible category badge',
    assert: (s) => s.includes('CATEGORY_BADGE[categoryOf(n)]') && /aria-label=\{`Category: \$\{categoryOf\(n\)\}`\}/.test(s),
    mutations: [(s) => s.replace('CATEGORY_BADGE[categoryOf(n)]', "''")],
  },

                                                                             
  {
    id: 'settings-notif-policy-wired',
    file: SETTINGS,
    why: 'policy read via getPolicy on mount, written via setPolicy, optimistic with rollback',
    assert: (s) => {
      const sec = section(s, 'function NotificationsSection()');
      return (
        sec.includes('window.api.notifications') &&
        sec.includes('.getPolicy()') &&
        sec.includes('.setPolicy(') &&
        /const prev = policy;[\s\S]*?setPolicy\(next\);[\s\S]*?catch[\s\S]*?setPolicy\(prev\);/.test(sec)
      );
    },
    mutations: [
      (s) => s.replace('window.api.notifications.setPolicy(next)', 'Promise.resolve(next)'),
      (s) => s.replace('setPolicy(prev);', ''),
    ],
  },
  {
    id: 'settings-dnd-errors-still-delivered',
    file: SETTINGS,
    why: 'DND control must state plainly that errors are still delivered',
    assert: (s) => s.includes('Errors are still delivered during Do Not Disturb'),
    mutations: [(s) => s.replace('Errors are still delivered during Do Not Disturb.', '')],
  },
  {
    id: 'settings-workspace-mutes',
    file: SETTINGS,
    why: 'per-workspace mute list with add + named remove control',
    assert: (s) => {
      const sec = section(s, 'function NotificationsSection()');
      return (
        sec.includes('mutedWorkspaces: [...policy.mutedWorkspaces,') &&
        sec.includes('policy.mutedWorkspaces.filter((x) => x !== w)') &&
        /aria-label=\{`Unmute workspace \$\{w\}`\}/.test(sec) &&
        sec.includes('aria-label="Workspace folder to mute"')
      );
    },
    mutations: [
      (s) => s.replace('aria-label={`Unmute workspace ${w}`}', ''),
      (s) => s.replace('aria-label="Workspace folder to mute"', ''),
    ],
  },

                                                                             
  {
    id: 'jobs-history-wired',
    file: TASKS_MODAL,
    why: 'history list from subagentJobs.history, detail from subagentJobs.get',
    assert: (s) => s.includes('window.api.subagentJobs.history(') && /window\.api\.subagentJobs\s*\n?\s*\.get\(|window\.api\.subagentJobs\.get\(/.test(s),
    mutations: [
      (s) => s.replace('window.api.subagentJobs.history(', 'window.api.subagentJobsNOPE.history('),
      (s) => s.replace('window.api.subagentJobs\n      .get(', 'window.api.subagentJobsNOPE\n      .get(').replace('window.api.subagentJobs.get(', 'window.api.subagentJobsNOPE.get('),
    ],
  },
  {
    id: 'jobs-truncation-disclosed',
    file: TASKS_MODAL,
    why: 'BoundedJobText.truncated must render an explicit notice with originalChars, never a silent clip',
    assert: (s) =>
      /bounded\.truncated\s*&&[\s\S]{0,400}?originalChars/.test(s) &&
      /Truncated \u2014 showing/.test(s),
    mutations: [
      (s) => s.replace('{bounded.truncated && (', '{false && ('),
      (s) => s.replace('{bounded.originalChars.toLocaleString()}', "'?'"),
    ],
  },
  {
    id: 'jobs-long-text-scrolls',
    file: TASKS_MODAL,
    why: 'bounded texts live in a scroll container, not an unbounded page',
    assert: (s) => /max-h-56 overflow-y-auto[\s\S]{0,600}?\{bounded\.text/.test(s),
    mutations: [(s) => s.replace('max-h-56 overflow-y-auto', '')],
  },
  {
    id: 'jobs-history-a11y-names',
    file: TASKS_MODAL,
    why: 'history view controls carry accessible names',
    assert: (s) =>
      s.includes('aria-label="Refresh job history"') &&
      /aria-label=\{`View job \$\{j\.title \|\| j\.id\}`\}/.test(s) &&
      s.includes('aria-label="Background tasks view"') &&
      /aria-pressed=\{view === 'history'\}/.test(s),
    mutations: [
      (s) => s.replace('aria-label="Refresh job history"', ''),
      (s) => s.replace("aria-pressed={view === 'history'}", ''),
    ],
  },

                                                                              
  {
    id: 'ledger-wired-with-filters',
    file: SETTINGS,
    why: 'audit table reads actionLedger.list with tool/decision/session/limit filters',
    assert: (s) => {
      const sec = section(s, 'function ActionLedgerSection()');
      return (
        sec.includes('window.api.actionLedger') &&
        sec.includes('.list({') &&
        sec.includes('tool: toolFilter.trim() || undefined') &&
        sec.includes('decision: decisionFilter || undefined') &&
        sec.includes('sessionId: sessionFilter.trim() || undefined') &&
        sec.includes('limit,') &&
        sec.includes('sort((a, b) => b.ts - a.ts)')
      );
    },
    mutations: [
      (s) => s.replaceAll('window.api.actionLedger', 'window.api.actionNOPE'),
      (s) => s.replace('decision: decisionFilter || undefined,', ''),
    ],
  },
  {
    id: 'ledger-never-html',
    file: SETTINGS,
    why: 'redacted ledger entries are rendered as text nodes, never as HTML',
    assert: (s) => !section(s, 'function ActionLedgerSection()').includes('dangerouslySetInnerHTML'),
    mutations: [
      (s) =>
        s.replace(
          'function ActionLedgerSection() {',
          'function ActionLedgerSection() {\n  const evil = { dangerouslySetInnerHTML: true };\n  void evil;',
        ),
    ],
  },
  {
    id: 'ledger-decision-distinct',
    file: SETTINGS,
    why: 'approve/deny/auto-allow are visually distinct decision badges',
    assert: (s) => {
      const sec = section(s, 'const DECISION_BADGE');
      return /approve:\s*'success'/.test(s) && /deny:\s*'danger'/.test(s) && (sec.includes("'auto-allow'") || s.includes("'auto-allow': 'neutral'"));
    },
    mutations: [(s) => s.replace("deny: 'danger',", "deny: 'success',")],
  },

                                                                               
  {
    id: 'offline-titlebar-unsubscribes',
    file: TITLE_BAR,
    why: 'the offline effect must return its unsubscribe (no listener leak)',
    assert: (s) =>
      /const unsubscribe = window\.api\.offline\?\.onOffline\([\s\S]*?return \(\) => \{[\s\S]*?unsubscribe\?\.\(\);[\s\S]*?\};\s*\}, \[\]\);/.test(s),
    mutations: [
      (s) => s.replace(/(const unsubscribe = window\.api\.offline\?\.onOffline\([\s\S]*?)unsubscribe\?\.\(\);/, '$1'),
      (s) => s.replace('const unsubscribe = window.api.offline?.onOffline(', 'window.api.offline?.onOffline('),
    ],
  },
  {
    id: 'offline-titlebar-indicator',
    file: TITLE_BAR,
    why: 'quiet named offline indicator in the title bar',
    assert: (s) => /role="status"[\s\S]{0,80}?aria-label="Offline"/.test(s) && s.includes('{offline && ('),
    mutations: [(s) => s.replace('aria-label="Offline"', '')],
  },
  {
    id: 'offline-settings-matrix',
    file: SETTINGS,
    why: 'capability matrix renders works/queues/blocked and also unsubscribes',
    assert: (s) => {
      const sec = section(s, 'function OfflineSection()');
      return (
        sec.includes('state.matrix.works') &&
        sec.includes('state.matrix.queues') &&
        sec.includes('state.matrix.blocked') &&
        sec.includes('aria-label="Offline capability matrix"') &&
        /const unsubscribe = window\.api\.offline\?\.onOffline\([\s\S]*?unsubscribe\?\.\(\);/.test(sec)
      );
    },
    mutations: [
      (s) => s.replace('state.matrix.blocked', 'state.matrix.works'),
      (s) => {
        const sec = section(s, 'function OfflineSection()');
        return s.replace(sec, sec.replace('unsubscribe?.();', ''));
      },
    ],
  },
];

let failures = 0;
let mutationsProven = 0;

for (const check of CHECKS) {
  const src = read(check.file);
  let ok = false;
  try {
    ok = !!check.assert(src);
  } catch {
    ok = false;
  }
  if (!ok) {
    failures++;
    console.error(`RED  ${check.id} - ${check.file}: ${check.why}`);
    continue;
  }
                                                    
  for (let i = 0; i < check.mutations.length; i++) {
    const mutated = check.mutations[i](src);
    if (mutated === src) {
      failures++;
      console.error(`RED  ${check.id} - mutation #${i + 1} was a no-op (teeth unproven)`);
      continue;
    }
    let stillGreen = false;
    try {
      stillGreen = !!check.assert(mutated);
    } catch {
      stillGreen = false;
    }
    if (stillGreen) {
      failures++;
      console.error(`RED  ${check.id} - mutation #${i + 1} did NOT trip the check (no teeth)`);
    } else {
      mutationsProven++;
    }
  }
}

if (failures > 0) {
  console.error(`parity-p0-ui FAILED - ${failures} problem(s) across ${CHECKS.length} checks`);
  process.exit(1);
}
console.log(
  `parity-p0-ui OK - ${CHECKS.length} checks green, ${mutationsProven} mutation self-tests proved teeth. Static shape only.`,
);
