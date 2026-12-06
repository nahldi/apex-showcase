import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
let failed = false;

function check(condition, message) {
  if (condition) return;
  failed = true;
  console.error(`FAIL: ${message}`);
}

check(!/healApexCodexAuthFromDefault|readValidCodexAuthFile|defaultSnapshot|hasDefaultAuth/.test(main),
  'default-home auth import and healing must remain retired');
check(!/path\.join\(defaultCodexHome,\s*['"]auth\.json['"]\)/.test(main),
  'auth recovery must never read default-home auth.json');
check(/prepareCodexHomeEssentials\(defaultCodexHome, apexCodexHome\)/.test(main)
  && /skipped:\s*\['auth\.json:isolated'\]/.test(main),
  'CODEX_HOME migration must skip auth while retaining safe customization migration');
check(/const home = apexCodexHomeForSpawn\(\)|CODEX_HOME:\s*(?:ensureApexCodexHome|apexCodexHomeForSpawn)\(\)/.test(main), 'ask_codex must use the isolated Apex CODEX_HOME');
check(/function emitCodexSignedOutNotice/.test(main), 'signed-out failures must have one actionable notice path');
check(/ChatGPT is signed out/.test(main) && /Settings/.test(main), 'signed-out notice must explain the action');
check((main.match(/emitCodexSignedOutNotice\(/g) || []).length >= 3, 'both interactive and worker Codex paths must use the one de-duplicated notice');
check(/function rearmDurableWakeAfterCodexAuth/.test(main), 'auth restoration must have a durable-wake rearm hook');
check(/redeliverWakeEnvelopes\(\)/.test(main) && /durableAgentResults\.keys\(\)/.test(main), 'auth restoration must redeliver envelopes and revisit queued result sessions');
check(/resetOpenAIAccountUsage\([\s\S]*?if \(activeId\) rearmDurableWakeAfterCodexAuth\(\)/.test(main),
  'successful managed add or switch must rearm durable wake delivery');

if (failed) process.exit(1);
console.log('Codex auth + wake contract OK');
