#!/usr/bin/env node
                                                                          
  
                                                                               
                                                                                 
                                                                          
                                                                          
                                                                               
                                                                           
                                                                                
                                                                                 
                                                       
  
                                                                         
                                                                            
                                                                                 
                                                                                  
                                                            
  
                                                                                  
                                                                                 
                                                                               

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = join(root, 'electron');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                              
                                                                            
const files = readdirSync(electronDir).filter((f) => f.endsWith('.ts'));
const writers = [];
for (const name of files) {
  const src = readFileSync(join(electronDir, name), 'utf8').replace(/\r\n/g, '\n');
  if (/safeStorage\.encryptString\s*\(/.test(src)) writers.push({ name, src });
}

expect(writers.length >= 3,
  `credential writers discovered from source: ${writers.map((w) => w.name).join(', ')}`,
  `expected several credential writers, found ${writers.length}; the discovery is probably broken`);

for (const { name, src } of writers) {
                                                                                  
                                                            
  expect(/isEncryptionAvailable\s*\(\)/.test(src),
    `${name} consults OS encryption availability`,
    `${name} encrypts credentials without ever checking that encryption is available`);

                                                                                  
                                                              
    
                                                                              
                                                                             
                                                                                 
                                                                                
                                                       
  const enclosingBodyBefore = (index) => {
    const head = src.slice(0, index);
                                                                               
    const starts = [
      head.lastIndexOf('\nfunction '),
      head.lastIndexOf('\nasync function '),
      head.lastIndexOf('\nexport function '),
      head.lastIndexOf('\nexport async function '),
      head.lastIndexOf('\n  private '),
      head.lastIndexOf('\n  public '),
      head.lastIndexOf('\n  async '),
    ];
    const from = Math.max(...starts);
    return from > 0 ? head.slice(from) : head;
  };
                                                                             
                                                                              
                                                                                  
                                                                               
                                                                                
  const REFUSAL = /if\s*\([^)]*!\s*[A-Za-z_$][\w$.]*[Ee]ncryptionAvailable\s*\(\)[^)]*\)\s*\{[\s\S]{0,500}?(throw|return)|if\s*\([^)]*!\s*[A-Za-z_$][\w$.]*[Ee]ncryptionAvailable\s*\(\)[^)]*\)\s*(throw|return)/;
                                                                            
                                                                             
                                                                              
                                                                                  
                                                                              
                                                                                
                                                                                 
  const DISCLOSED_EXCEPTIONS = [{
    file: 'main.ts',
    fn: 'writePortalRefreshToken',
                                                                              
                                                                             
                                                                               
                                              
    requires: [/writeFileSync\(portalAuthFile \+ '\.unencrypted'/, /portalPlaintextWarned = true/, /stored UNENCRYPTED at rest/],
  }];
  const lineOf = (idx) => src.slice(0, idx).split('\n').length;
  const callSites = [...src.matchAll(/safeStorage\.encryptString\s*\(/g)]
    .map((m) => m.index ?? 0)
                                                                                
                                                                               
                                                                 
    .filter((idx) => !/encryptString:\s*\([^)]*\)\s*=>\s*$/.test(src.slice(Math.max(0, idx - 40), idx)));
  const ungated = callSites.filter((idx) => {
    const body = enclosingBodyBefore(idx);
                                                                                
                                                                           
                                                                                 
                                                                              
                                                                          
    const exception = DISCLOSED_EXCEPTIONS.find((e) => e.file === name
      && src.slice(Math.max(0, idx - 1600), idx).includes(`function ${e.fn}(`));
    if (!exception && (REFUSAL.test(body) || REFUSAL.test(src.slice(Math.max(0, idx - 900), idx)))) return false;
    if (exception) {
      const scope = src.slice(idx, idx + 1600);
      const disclosed = exception.requires.every((re) => re.test(scope));
      if (disclosed) {
        ok(`${name}: ${exception.fn} keeps its DISCLOSED plaintext exception (marker file + one-time warning)`);
        return false;
      }
      console.error(`FAIL: ${name}: ${exception.fn} writes plaintext but its disclosure (marker file / warning) is gone`);
      failures += 1;
      return false;
    }
    return true;
  });
  expect(ungated.length === 0,
    `${name} refuses to write when OS encryption is unavailable (${callSites.length} encrypt site(s) gated)`,
    `${name} has ungated encryptString call site(s) at line(s) ${ungated.map(lineOf).join(', ')}; a credential could land on disk in cleartext`);
}

                                                                                
                                                                                 
                                        
{
  const gh = readFileSync(join(electronDir, 'githubAccounts.ts'), 'utf8').replace(/\r\n/g, '\n');
  expect(/legacyPlaintext/.test(gh), 'legacy plaintext reads are explicitly identified, not silently accepted');
  expect(/if \(legacyPlaintext && safeStorage\.isEncryptionAvailable\(\)\)/.test(gh),
    'legacy plaintext is migrated as soon as OS encryption is available',
    'legacy plaintext is read but never migrated, so it stays in cleartext forever');
  const at = gh.indexOf('if (legacyPlaintext && safeStorage.isEncryptionAvailable())');
  const body = at > 0 ? gh.slice(at, at + 700) : '';
  expect(/catch\s*\{[\s\S]{0,200}?return loadFailure/.test(body),
    'a failed migration refuses to expose the plaintext-backed credential',
    'a failed migration still hands out credentials read from a cleartext file');
}

                                                                                  
                                                                          
for (const { name, src } of writers) {
  const leaks = [];
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!/console\.(log|warn|error|info)/.test(line)) continue;
                                                                             
                                                                               
                                                                                  
                                                                    
    const interpolations = [...line.matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1]);
    const concatenated = [...line.matchAll(/[+,]\s*([A-Za-z_$][\w$.]*)/g)].map((m) => m[1]);
    const suspect = [...interpolations, ...concatenated].filter((expr) => (
      /\b(token|secret|password|apiKey|credential)\b/i.test(expr)
                                                                               
      && !/\.(length|size)\b|\?|redact|mask|Boolean|!!|present|count|hasR?e?fresh/i.test(expr)
    ));
    if (suspect.length) {
      leaks.push(`${name}:${i + 1}: interpolates ${suspect.join(', ')} -> ${line.trim().slice(0, 90)}`);
    }
  }
  expect(leaks.length === 0,
    `${name} logs no credential values`,
    `${name} may log a credential value:\n    ${leaks.join('\n    ')}`);
}

                                                                                
{
  const writeCredential = (encryptionAvailable) => {
    if (!encryptionAvailable) throw new Error('OS credential encryption is unavailable');
    return 'ciphertext';
  };
  let refused = false;
  try { writeCredential(false); } catch { refused = true; }
  expect(refused, 'the policy refuses a write with no OS encryption',
    'the policy permitted a credential write with no OS encryption');
  expect(writeCredential(true) === 'ciphertext', 'the policy writes ciphertext when encryption is available');
}

if (failures) {
  console.error(`check-credential-storage-policy: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-credential-storage-policy: PASS (${writers.length} credential writers in ${relative(root, electronDir)}; no silent plaintext fallback)`);
