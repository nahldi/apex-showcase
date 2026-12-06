                                                                                
                                                                            
                                                                             
                                                                               
                                                                               
                                                                           
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const scriptsDir = path.join(root, 'scripts');
const fail = (m) => {
  console.error('check:devlaunch-background FAIL: ' + m);
  process.exit(1);
};

const FLAG_RE = /APEX_TEST_BACKGROUND\s*:\s*['"]1['"]/;
const REAPER_HEAD_RE = /\b(taskkill|tasklist|powershell(?:\.exe)?|cmd(?:\.exe)?|where|wmic)\b/i;
const SYSTEM_FIRST_ARG_RE = /^['"](?:taskkill|powershell(?:\.exe)?|cmd(?:\.exe)?|where|wmic)/i;
const SPAWN_RE = /\b(spawn(?:Sync)?|execFile)\s*\(/g;

                                                                               
                                                                            
                                                                                  
                                                                                
                                                                            
                                                                             
                                                                      
                                                                               
                                                                                  
                                                                               
                                                                                 
const FOREGROUND_REQUIRED = new Set([
  'verify-embed-host-focus.mjs',
  'verify-embed-input.mjs',
  'verify-embed-positioning.mjs',
  'verify-embed-see-control.mjs',
]);

function lineOf(text, idx) {
  return text.slice(0, idx).split(/\n/).length;
}

function firstArgOf(callSlice) {
  const m = callSlice.match(/\b(?:spawn(?:Sync)?|execFile)\s*\(\s*([^,\n]+)/);
  return m ? m[1].trim() : '';
}

                                                                           
function assignmentsFor(text, name) {
  const out = [];
  const re = new RegExp('(?:const|let|var)\\s+' + name + '\\s*=\\s*([^;\\n]+)', 'g');
  let m;
  while ((m = re.exec(text))) out.push({ rhs: m[1], index: m.index });
  return out;
}

   
                                                                               
                                                                            
                                                
   
function isDevAppLaunch({ text, start, window, before, firstArg }) {
  if (/process\.execPath/.test(firstArg)) return false;
  if (SYSTEM_FIRST_ARG_RE.test(firstArg)) return false;

                                            
  if (/Apex Dev\.exe|Apex Dev-win32-x64|release[\\/'"`\s]+dev[\\/'"`\s]+Apex/i.test(firstArg)) {
    return true;
  }
  if (/Apex Dev\.exe|Apex Dev-win32-x64/.test(window)) return true;

  const hasRdp =
    /--remote-debugging-port/.test(window)
    || /--remote-debugging-port/.test(before.slice(-400));

  let varName = null;
  const varM = firstArg.match(/^([A-Za-z_$][\w$]*)$/);
  if (varM) varName = varM[1];

  let assignedPackagedDev = false;
  let assignedElectron = false;
  let assignedViaDevChannel = false;

  if (varName) {
    for (const a of assignmentsFor(text, varName)) {
      const rhs = a.rhs;
      if (/Apex Dev\.exe|Apex Dev-win32-x64|release[\\/'"`].*dev.*Apex/i.test(rhs)) {
        assignedPackagedDev = true;
      }
                                                                                        
      if (/executablePath\s*\(/.test(rhs)) {
                                                                       
        const local = text.slice(Math.max(0, a.index - 800), a.index + 200);
        if (
          /channelConfig\s*\(\s*['"]dev['"]\s*\)/.test(local)
          || /channelConfig\s*\(\s*['"]dev['"]\s*\)/.test(text)
          && /channelConfig\s*\(\s*['"]dev['"]\s*\)/.test(
            text.slice(0, a.index + 200),
          )
        ) {
                                                                               
                                                                              
          if (/channelConfig\s*\(\s*['"]dev['"]\s*\)/.test(text)) {
                                                                             
                                                                           
            const channelAssigns = assignmentsFor(text, 'channel');
            const channelNameAssigns = assignmentsFor(text, 'channelName');
            const channelIsDevLiteral = channelAssigns.some((c) =>
              /channelConfig\s*\(\s*['"]dev['"]\s*\)/.test(c.rhs)
            );
            const channelNameIsDev = channelNameAssigns.some((c) =>
              /['"]dev['"]/.test(c.rhs)
            );
            const channelNameDefaultProd = channelNameAssigns.some((c) =>
              /option\s*\(\s*['"]channel['"]\s*,\s*['"]prod['"]\s*\)/.test(c.rhs)
              || /['"]prod['"]/.test(c.rhs)
            );
            if (channelIsDevLiteral || channelNameIsDev) assignedViaDevChannel = true;
                                                                                
                                                                     
            if (!channelIsDevLiteral && !channelNameIsDev && channelNameDefaultProd) {
              assignedViaDevChannel = false;
            } else if (channelIsDevLiteral || channelNameIsDev) {
              assignedViaDevChannel = true;
            } else if (
              channelAssigns.length === 0
              && /channelConfig\s*\(\s*['"]dev['"]\s*\)/.test(text)
            ) {
              assignedViaDevChannel = true;
            }
          }
        }
      }
      if (
        /require\s*\(\s*['"]electron['"]\s*\)/.test(rhs)
        || /from\s+['"]electron['"]/.test(rhs)
      ) {
        assignedElectron = true;
      }
    }

    if (varName === 'DEV_EXE' || varName === 'devExe') {
      const resolvesActiveDevPointer =
        /const\s+DEV_ARTIFACT\s*=\s*resolveDevArtifact\(root\)/.test(text)
        && assignmentsFor(text, varName).some((a) => /DEV_ARTIFACT\.executablePath/.test(a.rhs));
      if (resolvesActiveDevPointer || /Apex Dev|release[\\/].*dev|Apex Dev-win32-x64/.test(text)) {
        assignedPackagedDev = true;
      }
    }
    if (varName === 'electronPath' || varName === 'electron') {
      assignedElectron = true;
    }
    if (varName === 'exe') {
                                                                                     
      if (
        /channelConfig\s*\(\s*['"]dev['"]\s*\)/.test(text)
        && assignmentsFor(text, 'exe').some((a) => /executablePath\s*\(/.test(a.rhs))
      ) {
        assignedViaDevChannel = true;
      }
      if (
        assignmentsFor(text, 'exe').some((a) =>
          /Apex Dev\.exe|Apex Dev-win32-x64|release[\\/'"`].*dev/i.test(a.rhs)
        )
      ) {
        assignedPackagedDev = true;
      }
    }
  }

                                                                             
  const isElectronAppLaunch =
    assignedElectron
    && (
      /--user-data-dir|APEX_TEST_BACKGROUND|--no-first-run/.test(window)
      || /path\.join\(\s*root\s*,\s*['"]electron['"]/.test(before + window)
      || /runtime/.test(window)
    );

  if (assignedPackagedDev || assignedViaDevChannel) return true;
  if (isElectronAppLaunch) return true;

                                                                   
  if (hasRdp) {
    const ctx = before.slice(-1200) + window;
    if (/Apex Dev\.exe|Apex Dev-win32-x64|channelConfig\s*\(\s*['"]dev['"]\s*\)|release[\\/'"`].*dev/i.test(ctx)) {
      return true;
    }
  }

  return false;
}

const files = fs
  .readdirSync(scriptsDir)
  .filter((f) => f.endsWith('.mjs'))
  .filter((f) => f !== 'check-devlaunch-background.mjs')
  .sort();

const sites = [];
const offenders = [];
const exempt = [];

for (const f of files) {
  const full = path.join(scriptsDir, f);
  const text = fs.readFileSync(full, 'utf8');
  let m;
  SPAWN_RE.lastIndex = 0;
  while ((m = SPAWN_RE.exec(text))) {
    const start = m.index;
                                                                                        
    const window = text.slice(start, start + 1200);
    const head = window.slice(0, 100);
    if (REAPER_HEAD_RE.test(head)) continue;
    if (/process\.kill/.test(head)) continue;

    const firstArg = firstArgOf(window);
    if (SYSTEM_FIRST_ARG_RE.test(firstArg)) continue;
    if (/process\.execPath/.test(firstArg)) continue;

    const before = text.slice(Math.max(0, start - 2500), start);
    if (!isDevAppLaunch({ text, start, window, before, firstArg })) continue;

    const line = lineOf(text, start);
    const hasFlag = FLAG_RE.test(window);
    const site = { file: f, line, firstArg, hasFlag };
    sites.push(site);
    if (!hasFlag) {
      if (FOREGROUND_REQUIRED.has(f)) exempt.push(site);
      else offenders.push(site);
    }
  }
}

if (sites.length === 0) {
  fail('found zero dev-launch call sites under scripts/*.mjs (matcher too narrow?)');
}

                                                                              
const required = [
  'check-dev-crash-restart-continuity.mjs',
  'check-headless-popup-containment.mjs',
  'check-multisession-render-perf.mjs',
  'self-test.mjs',
];
for (const req of required) {
  if (!sites.some((s) => s.file === req)) {
    fail('matcher missed known launch site: ' + req);
  }
}

if (offenders.length) {
  const okSites = sites.filter((s) => s.hasFlag);
  console.error(
    '  clean ('
      + okSites.length
      + '): '
      + okSites.map((s) => s.file + ':' + s.line).join(', '),
  );
  for (const o of offenders) {
    console.error(
      '  missing APEX_TEST_BACKGROUND:\'1\' at '
        + o.file
        + ':'
        + o.line
        + ' (spawn target '
        + o.firstArg
        + ')',
    );
  }
  fail(
    offenders.length
      + ' dev-launch call site(s) lack APEX_TEST_BACKGROUND:\'1\' in the spawn env (of '
      + sites.length
      + ' checked)',
  );
}

console.log(
  'check:devlaunch-background OK — '
    + sites.length
    + ' dev-launch call site(s) checked; '
    + (sites.length - exempt.length)
    + ' set APEX_TEST_BACKGROUND:\'1\', '
    + exempt.length
    + ' sanctioned foreground-required (allowlisted)',
);
if (exempt.length) {
  console.log(
    '  foreground-required (intentional): '
      + exempt.map((s) => s.file + ':' + s.line).join(', '),
  );
}
console.log(
  '  sites: ' + sites.map((s) => s.file + ':' + s.line).join(', '),
);
