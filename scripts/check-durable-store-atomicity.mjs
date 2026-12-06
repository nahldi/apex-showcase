#!/usr/bin/env node
   
                                
  
                                      
  
                                                                                    
                                                                               
                                                                                     
                                                                                
                               
  
                
                                                                                  
                                                              
                                                                              
                                                                           
                                                                            
                                                                       
  
                                                                                     
                                                                                 
                   
   
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  const full = join(root, p);
  return existsSync(full) ? readFileSync(full, 'utf8').replace(/\r\n/g, '\n') : '';
};
const snapshot = { main: read('electron/main.ts') };

                                                                                         
const DURABLE_STORES = [
  ['identities (named test credentials)', 'saveIdentities', 'identitiesFile'],
  ['provider auth (bedrock/vertex)', 'saveProviderAuthStore', 'providerAuthFile'],
  ['TOTP secrets', 'saveTotp', 'totpFile'],
  ['computer-use per-app policy', 'writeComputerUseAppPolicies', 'computerUsePolicyFile'],
];

function fnBody(main, name) {
  const start = main.indexOf(`function ${name}(`);
  if (start < 0) return null;
  const end = main.indexOf('\n}\n', start);
  return end < 0 ? null : main.slice(start, end + 3);
}

function inspect({ main }) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };

                                                                                  
  for (const [label, fn, target] of DURABLE_STORES) {
    const body = fnBody(main, fn);
    need(!!body, `${label}: writer ${fn} not found`);
    if (!body) continue;
                                                                              
                                                                                 
                                                                        
                                                                                 
                                                                                
                        
    const writesDirectly = new RegExp(`atomicWriteSync\\(\\s*${target}`).test(body);
    const writesViaCredentialHelper = new RegExp(`writeEncryptedCredentialSync\\(\\s*${target}`).test(body);
    need(writesDirectly || writesViaCredentialHelper,
      `${label}: must write through the shared atomicWriteSync(${target}, ...) or writeEncryptedCredentialSync(${target}, ...)`);
    if (writesViaCredentialHelper) {
      const helper = fnBody(main, 'writeEncryptedCredentialSync');
      need(!!helper && /atomicWriteSync\(\s*file\s*,/.test(helper),
        `${label}: writeEncryptedCredentialSync must itself use the shared atomic writer`);
      need(!!helper && /isEncryptionAvailable\(\)/.test(helper) && /return false/.test(helper),
        `${label}: writeEncryptedCredentialSync must refuse rather than persist cleartext`);
    }
    need(!/fs\.writeFileSync\(/.test(body),
      `${label}: must not call fs.writeFileSync directly — that is the non-atomic path F1/F10 flagged`);
    need(!/fs\.renameSync\(/.test(body),
      `${label}: must not hand-roll its own rename — reuse the shared writer's retrying rename`);
    need(!/\.tmp'/.test(body) && !/\+ '\.tmp'/.test(body),
      `${label}: must not build its own temp path (a FIXED tmp lets two writers collide)`);
  }

                                                                   
  const writer = fnBody(main, 'atomicWriteSync');
  need(!!writer, 'atomicWriteSync (the shared crash-safe writer) must exist');
  if (writer) {
    need(/const tmp = atomicTmpPath\(file\);/.test(writer),
      'atomicWriteSync must derive its temp path from atomicTmpPath (per-write, namespaced)');
    need(/fs\.openSync\(tmp, 'wx'/.test(writer),
      "atomicWriteSync must open the temp EXCLUSIVELY ('wx') so a colliding writer fails loudly");
    need(/fs\.fsyncSync\(fd\);/.test(writer),
      'atomicWriteSync must fsync before rename — without it a crash can leave a zero-length file');
    const writeAt = writer.indexOf('writeAllSync(');
    const syncAt = writer.indexOf('fs.fsyncSync(fd)');
    const renameAt = writer.indexOf('atomicRenameWithRetry(');
    need(writeAt > -1 && syncAt > writeAt && renameAt > syncAt,
      'atomicWriteSync must run write -> fsync -> rename IN THAT ORDER');
    need(/sweepAtomicOrphans\(file/.test(writer),
      'atomicWriteSync must sweep its own orphaned temps');
  }

                                                                                 
                                                
  const tmpFn = fnBody(main, 'atomicTmpPath');
  need(!!tmpFn, 'atomicTmpPath must exist');
  if (tmpFn) {
    const src = `
      const path = require('node:path');
      const crypto = require('node:crypto');
      const process = { pid: 4242 };
      let __atomicWriteSeq = 0;
      const ATOMIC_TMP_MARK = ${JSON.stringify(/const ATOMIC_TMP_MARK\s*=\s*'([^']+)'/.exec(main)?.[1] || 'apextmp')};
      ${tmpFn.replace(/:\s*string/g, '')}
      return atomicTmpPath;
    `;
    try {
      // eslint-disable-next-line no-new-func
      const atomicTmpPath = new Function('require', src)((await0) => require0(await0));
      const a = atomicTmpPath('/data/store.json');
      const b = atomicTmpPath('/data/store.json');
      need(a !== b,
        'two writes to the SAME target must produce DIFFERENT temp paths (F10: a fixed tmp lets writers splice each other)');
      need(a !== '/data/store.json.tmp' && b !== '/data/store.json.tmp',
        'the temp path must not be the fixed `<file>.tmp` form');
      need(String(a).includes('store.json'),
        'the temp path should stay adjacent to its target so the rename is same-volume/atomic');
    } catch (err) {
      failures.push('atomicTmpPath behavioural check failed: ' + (err?.message || String(err)));
    }
  }

                                                                    
  const fixedTmp = [...main.matchAll(/const tmp = ([A-Za-z_$][\w$]*) \+ '\.tmp';/g)].map((m) => m[1]);
  need(fixedTmp.length === 0,
    `no durable write may use a FIXED "<file>.tmp" temp path (found: ${fixedTmp.join(', ') || 'none'})`);

  return failures;
}

                                                                                  
import * as nodePath from 'node:path';
import * as nodeCrypto from 'node:crypto';
function require0(id) {
  if (id === 'node:path' || id === 'path') return nodePath;
  if (id === 'node:crypto' || id === 'crypto') return nodeCrypto;
  throw new Error('unexpected require in lifted code: ' + id);
}

const failures = inspect(snapshot);
if (failures.length) {
  console.error(`check-durable-store-atomicity: FAIL (${failures.length})`);
  for (const f of failures) console.error('- ' + f);
  process.exit(1);
}

                                                                               
const mutants = [
  ['identities back to a plain write', 'main',
    "  writeEncryptedCredentialSync(identitiesFile, json, 'the saved test identities');",
    "  fs.writeFileSync(identitiesFile, json, 'utf-8');"],
  ['provider auth back to a plain write', 'main',
    "  return writeEncryptedCredentialSync(providerAuthFile, json, 'the provider auth store');",
    "  fs.writeFileSync(providerAuthFile, json, 'utf-8');\n  return true;"],
  ['TOTP back to a plain write', 'main',
    "  writeEncryptedCredentialSync(totpFile, json, 'the stored TOTP secrets');",
    "  fs.writeFileSync(totpFile, json, 'utf-8');"],
  ['computer-use policy back to a fixed tmp + unsynced rename', 'main',
    '    atomicWriteSync(computerUsePolicyFile, JSON.stringify(store, null, 2));',
    "    const tmp = computerUsePolicyFile + '.tmp';\n    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');\n    fs.renameSync(tmp, computerUsePolicyFile);"],
  ['fsync dropped from the shared writer', 'main',
    '    fs.fsyncSync(fd);\n    fs.closeSync(fd);\n    fd = null;\n    atomicRenameWithRetry(tmp, file);',
    '    fs.closeSync(fd);\n    fd = null;\n    atomicRenameWithRetry(tmp, file);'],
  ['exclusive temp open weakened', 'main', "fd = fs.openSync(tmp, 'wx', 0o600);", "fd = fs.openSync(tmp, 'w', 0o600);"],
];
for (const [label, file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutation anchor missing: ${label}`);
  const mutant = { ...snapshot, [file]: snapshot[file].split(from).join(to) };
  if (inspect(mutant).length === 0) throw new Error(`mutation survived: ${label}`);
}
console.log(`check-durable-store-atomicity: PASS (${DURABLE_STORES.length} durable stores on the shared atomic+fsync writer, unique temps, ${mutants.length} mutation teeth rejected)`);
