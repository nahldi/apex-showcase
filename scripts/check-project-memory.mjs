                                                                               
                                                                                     
                                                                               
                                                                                  
                                                                               
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transform } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const chat = readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8');
const fail = (m) => { console.error(`check-project-memory: FAIL - ${m}`); process.exit(1); };

                                                                                
                           
if (!/name: 'remember',/.test(main)) fail('the remember tool must be defined');
if (!/\bremember: 'low',/.test(main)) fail('remember must be risk-tagged low');
                                                                              
                                                                         
                                                                                      
const rememberStart = main.indexOf("if (name === 'remember')");
const memoryCoreStart = main.indexOf("if (name === 'memory_core')", rememberStart);
const handler = rememberStart >= 0 && memoryCoreStart > rememberStart
  ? main.slice(rememberStart, memoryCoreStart)
  : '';
if (!handler) fail('the remember dispatch handler must exist');
if (!/readSessionWorkspaceDir\(sessionId\)/.test(handler)) fail('remember must scope to the session workspace');
                                                                               
                                                                               
                                                                       
if (!/appendProjectMemoryLine\(ws, fact/.test(handler)) fail('remember must route through appendProjectMemoryLine');
const appender = main.match(/function appendProjectMemoryLine\([\s\S]*?\n\}/);
if (!appender) fail('appendProjectMemoryLine shared writer must exist');
const coreFileHelperLine = main.match(/function coreMemoryFile\([^\n]+/)?.[0] || '';
if (!/coreMemoryFile\(ws\)/.test(appender[0]) || !/path\.join\(ws, '\.apex', 'MEMORY\.md'\)/.test(coreFileHelperLine)) {
  fail('appendProjectMemoryLine must write to <workspace>/.apex/MEMORY.md');
}
const editor = main.match(/function editCoreMemory\([\s\S]*?\n\}/);
const remover = main.match(/function removeCoreLineExact\([\s\S]*?\n\}/);
const durable = main.match(/function writeCoreMemoryDurableSync\([\s\S]*?\n\}/);
if (!editor || !remover) fail('all core MEMORY.md mutation functions must exist');
if (!durable) fail('strict core MEMORY.md durable writer must exist');
for (const [name, source, target] of [
  ['appendProjectMemoryLine', appender[0], 'file'],
  ['editCoreMemory', editor[0], 'file'],
                                                                                  
  ['removeCoreLineExact', remover[0], 'record.file'],
]) {
  if (/fs\.writeFileSync\(|\.tmp['`"]|\.undo\./.test(source)) fail(`${name} must not use direct or fixed-temp writes`);
  const durableCall = new RegExp(`writeCoreMemoryDurableSync\\(${target.replace('.', '\\.')},`);
  if (!durableCall.test(source)) fail(`${name} must route through the strict core-memory writer`);
}

                                                                                
                                                                               
                                                        
const atomicStart = main.indexOf('let __atomicWriteSeq = 0;');
const atomicEnd = main.indexOf('function writeJson(', atomicStart);
if (atomicStart < 0 || atomicEnd < 0) fail('shared atomic writer source must exist');
const atomicSource = main.slice(atomicStart, atomicEnd);
const durableSource = `${atomicSource}\n${durable[0]}`;
for (const [pattern, message] of [
  [/function atomicTmpPath\(/, 'atomic writer must generate a temp path'],
  [/function writeCoreMemoryDurableSync\(/, 'strict core-memory writer must exist'],
  [/fs\.fsyncSync\(fd\)/, 'strict writer must fsync before rename'],
  [/atomicRenameWithRetry\(tmp, file\)/, 'strict writer must rename the completed temp'],
  [/fs\.unlinkSync\(tmp\)/, 'strict writer must clean only its temp on failure'],
]) {
  if (!pattern.test(durableSource)) fail(message);
}
const probeDir = mkdtempSync(path.join(os.tmpdir(), 'apex-project-memory-atomic-'));
try {
  const modulePath = path.join(probeDir, 'atomic-helper.mjs');
  const looksSecret = main.match(/function looksSecret\([\s\S]*?\n\}/)?.[0];
  const coreMemoryFile = main.match(/function coreMemoryFile\([^\n]+/)?.[0];
  const canonicalCoreIdentity = main.match(/function canonicalCoreIdentity\([\s\S]*?\n\}/)?.[0];
  const helperNames = [
    'categoryMemoryGenre',
    'defaultProjectMemoryBody',
    'splitProjectMemoryRouter',
    'joinProjectMemoryRouter',
    'appendProjectMemoryPreference',
    'readProjectMemoryFileRecords',
    'readCoreMemory',
  ];
  const helperSources = helperNames.map((name) =>
    main.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))?.[0] || '');
  if (!looksSecret || !coreMemoryFile || !canonicalCoreIdentity || helperSources.some((source) => !source)) {
    fail('typed core-memory dependencies must be extractable');
  }
  const compiled = await transform(
    `import realFs from 'node:fs';\nimport path from 'node:path';\nimport crypto from 'node:crypto';\nlet failFsync=false;\nconst fs=new Proxy(realFs,{get(target,prop){if(prop==='fsyncSync')return(fd)=>{if(failFsync)throw new Error('simulated fsync failure');return target.fsyncSync(fd)};return Reflect.get(target,prop)}});\n${atomicSource}\nfunction compareMutationPolicyPath(p){return String(path.resolve(String(p))).toLowerCase();}\nfunction inspectWorkspaceApexStorage(workspaceRaw,createApex){const workspace=path.resolve(String(workspaceRaw||''));const apexDir=path.join(workspace,'.apex');if(createApex)fs.mkdirSync(apexDir,{recursive:true});return{ok:true,exists:fs.existsSync(apexDir),workspace,apexDir,memoryPath:path.join(apexDir,'MEMORY.md')};}\nfunction secureWriteWorkspaceApexFile(storage,target,payload){const tmp=atomicTmpPath(target);const fd=fs.openSync(tmp,'w');try{fs.writeSync(fd,payload);fs.fsyncSync(fd);fs.closeSync(fd);}catch(e){try{fs.closeSync(fd);}catch{}try{fs.unlinkSync(tmp);}catch{}throw e;}fs.renameSync(tmp,target);}\n${durable[0]}\nconst MAX_CORE_LINE_CHARS=4000;\nconst CORE_MEMORY_CAP_CHARS=8000;\nconst TOPIC_MEMORY_CAP_CHARS=20000;\ntype TopicMemoryGenre='gotchas'|'conventions'|'env';\nconst TOPIC_MEMORY_GENRES:TopicMemoryGenre[]=['gotchas','conventions','env'];\n${looksSecret}\n${coreMemoryFile}\n${canonicalCoreIdentity}\n${helperSources.join('\n')}\nfunction loadMaintenanceState(){return {pins:{}};}\nfunction memoryTargetKey(){return 'probe-key';}\n${appender[0]}\n${editor[0]}\ntype UndoMutationResult='removed'|'absent'|'error';\n${remover[0]}\nexport { atomicTmpPath, writeCoreMemoryDurableSync, appendProjectMemoryLine, editCoreMemory, removeCoreLineExact };\nexport function setFailFsync(v){failFsync=!!v;}`,
    { loader: 'ts', format: 'esm', target: 'node22' },
  );
  writeFileSync(modulePath, compiled.code, 'utf8');
  const atomic = await import(`${pathToFileURL(modulePath).href}?v=${Date.now()}`);
  const target = path.join(probeDir, '.apex', 'MEMORY.md');
  mkdirSync(path.dirname(target), { recursive: true });
  const tempA = atomic.atomicTmpPath(target);
  const tempB = atomic.atomicTmpPath(target);
  if (tempA === tempB || path.dirname(tempA) !== path.dirname(target) || path.dirname(tempB) !== path.dirname(target)) {
    fail('atomic writer temps must be unique siblings of MEMORY.md');
  }
  writeFileSync(target, 'old body\n', 'utf8');
  atomic.writeCoreMemoryDurableSync(target, 'new body\n');
  if (readFileSync(target, 'utf8') !== 'new body\n') fail('production atomic writer did not replace the target exactly');
  if (readdirSync(path.dirname(target)).some((name) => name.includes('__apextmp__'))) fail('production atomic writer leaked a temp after success');

                                                                          
                                                                  
  writeFileSync(target, '# Project memory\n\n## Router\n', 'utf8');
  const preferenceResult = atomic.appendProjectMemoryLine(probeDir, 'bounded preference', 'preference');
  const preferenceBody = readFileSync(target, 'utf8');
  const preferenceHeadingAt = preferenceBody.indexOf('## Preferences');
  const preferenceLineAt = preferenceBody.indexOf('[preference] bounded preference');
  const preferenceRouterAt = preferenceBody.indexOf('## Router');
  if (!preferenceResult?.ok || preferenceHeadingAt < 0 || preferenceLineAt <= preferenceHeadingAt || preferenceRouterAt <= preferenceLineAt) {
    fail('preference append must commit inside ## Preferences above the terminal ## Router');
  }

  const prior = '# Project memory\n\n- (2026-07-15) [fact] prior bytes\n';
  const assertFailureSafe = (label, result) => {
    if (!result) fail(`${label} did not return a truthful fsync failure`);
    if (readFileSync(target, 'utf8') !== prior) fail(`${label} changed prior target bytes after fsync failure`);
    if (readdirSync(path.dirname(target)).some((name) => name.includes('__apextmp__'))) fail(`${label} leaked its failed temp`);
  };
  atomic.setFailFsync(true);
  writeFileSync(target, prior, 'utf8');
                                                                             
                                                  
  const appendResult = atomic.appendProjectMemoryLine(probeDir, 'new append', 'preference');
  assertFailureSafe('appendProjectMemoryLine', appendResult?.ok === false && /simulated fsync failure/.test(appendResult.error || ''));
  const editResult = atomic.editCoreMemory(probeDir, 'replace', { match: 'prior bytes' }, 'new edit');
  assertFailureSafe('editCoreMemory', editResult?.ok === false && /simulated fsync failure/.test(editResult.error || ''));
  const removeResult = atomic.removeCoreLineExact(probeDir, '- (2026-07-15) [fact] prior bytes');
  assertFailureSafe('removeCoreLineExact', removeResult === 'error');
} finally {
  rmSync(probeDir, { recursive: true, force: true });
}

                                                                              
if (!/\.apex\/MEMORY\.md/.test(chat)) fail('buildAugmentedSystem must read .apex/MEMORY.md');
if (!/# Project memory \(\.apex\/MEMORY\.md/.test(chat)) {
  fail('the project memory must be injected as a labeled system block every turn');
}

                                                    
if (!/call the remember tool to record it in \.apex\/MEMORY\.md/.test(main)) {
  fail('the host notice must tell agents to use the remember tool');
}

console.log('check-project-memory: OK');
