#!/usr/bin/env node
                                                                              
  
                                                                               
                                                                                 
                                                                               
                                                                           
                                                                                
                                                                               
                                                                             
                                                                             
                                                                               
       
  
                                                                             
                                                                               
                                                                       
  
                                                                              
                                                                   

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const mainSrc = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                                
{
  const at = mainSrc.indexOf('async function installSignedCrxExtension(');
  const body = mainSrc.slice(at, mainSrc.indexOf('\n}', at));
  expect(/const verified = verifyCrx\(buffer, opts\.expectedId\);/.test(body),
    'the installer verifies the package before extracting it',
    'the installer does not verify the package; a renamed or modified CRX would install');
  const verifyAt = body.indexOf('verifyCrx(');
  const extractAt = body.indexOf('extractArchive(');
  expect(verifyAt > 0 && extractAt > 0 && verifyAt < extractAt,
    'verification runs BEFORE extraction, so a refused package never reaches disk',
    'extraction happens before verification, so a refused package is already unpacked');
  expect(/if \(!verified\.ok\)[\s\S]{0,180}?return \{ ok: false/.test(body),
    'a failed verification refuses the install',
    'a failed verification does not stop the install');
  expect(/canonicalExtensionInstallKey\([\s\S]{0,180}?extensionId: verified\.derivedId/.test(body),
    'the managed install path is bound to the verified signer-derived id',
    'the managed install path is not bound to the verified extension identity');
}
expect(/installSignedCrxExtension\(tmpCrx, \{ expectedId: id, source: 'web_store' \}\)/.test(mainSrc),
  'a Web Store download is bound to the id that was requested',
  'the Web Store path does not bind the download to the requested id, so a substituted package installs under it');
expect(/filters: \[\{ name: 'Signed Chrome extension', extensions: \['crx'\] \}\]/.test(mainSrc),
  'the signed-package picker accepts CRX only',
  'the normal package picker accepts an unsigned archive');
expect(/ipcMain\.handle\('browser:installUnpackedExtension'[\s\S]{0,320}?properties: \['openDirectory'\]/.test(mainSrc),
  'unsigned developer code uses a separate explicit folder flow',
  'unsigned developer code is mixed into the signed package flow');

                                                                                
{
  const at = mainSrc.indexOf("ipcMain.handle('browser:openExtensionPopup'");
  const body = mainSrc.slice(at, at + 6000);
  expect(/popWin\.webContents\.on\('will-navigate'/.test(body) && /ev\.preventDefault\(\)/.test(body),
    'the popup cannot navigate away from its own extension origin',
    'the popup can navigate anywhere, becoming a chrome-less window with a preload attached');
  expect(/popWin\.webContents\.setWindowOpenHandler\(\(\{ url \}\) => \{[\s\S]{0,240}?action: 'deny'/.test(body),
    'the popup cannot open child windows that would inherit its relaxed preferences',
    'the popup can open child windows, which inherit contextIsolation:false');
  expect(/nodeIntegration: false/.test(body),
    'the popup has no Node integration',
    'the popup runs third-party extension code WITH Node integration');
                                                                                  
                                                                               
                                                                             
                                                                                
                                                                                  
                                                                                
  expect(/contextIsolation: true/.test(body),
    'the popup runs context-isolated',
    'the popup runs third-party extension code WITHOUT context isolation');
  expect(/sandbox: true/.test(body),
    'the popup runs sandboxed',
    'the popup runs third-party extension code UNSANDBOXED');
  expect(/`popWin\.webContents\.session` is the SHARED/.test(body),
    'the shared-session hazard is documented at the point where it would be made',
    'the shared-session hazard note is gone; a future edit could replace the browser permission policy from here');
}

                                                                                
const tmp = mkdtempSync(join(tmpdir(), 'apex-crx-guard-'));
try {
  const bundle = join(tmp, 'crxVerify.mjs');
  execFileSync(process.execPath, [
    join(root, 'node_modules', 'esbuild', 'bin', 'esbuild'),
    join(root, 'electron', 'crxVerify.ts'),
    '--bundle', '--format=esm', '--platform=node', `--outfile=${bundle}`, '--log-level=silent',
  ], { cwd: root });
  const { verifyCrx, deriveExtensionId } = await import(`file://${bundle.replace(/\\/g, '/')}`);

  const varint = (n) => {
    const out = [];
    while (n > 127) { out.push((n & 0x7f) | 0x80); n = Math.floor(n / 128); }
    out.push(n);
    return Buffer.from(out);
  };
  const lenField = (num, payload) => Buffer.concat([varint(num * 8 + 2), varint(payload.length), payload]);
  const MAGIC = Buffer.from('Cr24', 'latin1');
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); return b; };

  function buildCrx3(privateKey, pubDer, zip) {
    const signedHeaderData = lenField(1, crypto.createHash('sha256').update(pubDer).digest().subarray(0, 16));
    const signer = crypto.createSign('sha256');
    signer.update(Buffer.from('CRX3 SignedData\x00', 'latin1'));
    signer.update(u32(signedHeaderData.length));
    signer.update(signedHeaderData);
    signer.update(zip);
    const proof = Buffer.concat([lenField(1, pubDer), lenField(2, signer.sign(privateKey))]);
    const header = Buffer.concat([lenField(2, proof), lenField(10000, signedHeaderData)]);
    return Buffer.concat([MAGIC, u32(3), u32(header.length), header, zip]);
  }

  const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pubDer = kp.publicKey.export({ format: 'der', type: 'spki' });
  const realId = deriveExtensionId(pubDer);
  const zip = Buffer.from('PK\x03\x04 extension payload');
  const crx3 = buildCrx3(kp.privateKey, pubDer, zip);

  const good = verifyCrx(crx3);
  expect(good.ok === true, 'a correctly signed CRX3 verifies',
    `a valid package was refused: ${good.ok ? '' : good.reason + ' ' + good.detail}`);
  expect(good.ok && good.derivedId === realId && /^[a-p]{32}$/.test(good.derivedId),
    'the extension id is DERIVED from the signing key, not taken from the caller',
    'the id is not derived from the key, so identity is whatever the caller claims');
  expect(good.ok && good.zipStart > 12 && good.zipStart < crx3.length,
    'the payload offset is resolved from the verified header');

  const tampered = Buffer.from(crx3);
  tampered[tampered.length - 2] ^= 0xff;
  const t = verifyCrx(tampered);
  expect(!t.ok && t.reason === 'rejected_signature',
    'a package modified after signing is REFUSED (the substituted-download case)',
    'a modified payload still verifies, so the signature check is not covering the payload');

  const mismatch = verifyCrx(crx3, 'a'.repeat(32));
  expect(!mismatch.ok && mismatch.reason === 'rejected_identity',
    'a package cannot install under a requested id it does not own',
    'a package installed under a borrowed id, which is the whole defect');

                                                                           
                                                  
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const otherPub = other.publicKey.export({ format: 'der', type: 'spki' });
  const impostor = buildCrx3(other.privateKey, otherPub, zip);
  const imp = verifyCrx(impostor, realId);
  expect(imp.ok === false && imp.reason === 'rejected_identity',
    'a VALIDLY SIGNED package from a different key cannot claim another extension id',
    'a validly signed impostor was accepted under the requested id');
  expect(verifyCrx(impostor).ok === true,
    'that same impostor is internally consistent, which is why the id comparison is the load-bearing check',
    'the impostor failed for an unrelated reason, so this case did not actually test identity binding');

                                                                             
  expect(!verifyCrx(Buffer.from('not a crx')).ok, 'a non-CRX file is refused');
  expect(!verifyCrx(crx3.subarray(0, 40)).ok, 'a truncated package is refused');
  const huge = Buffer.concat([MAGIC, u32(3), u32(0x0fffffff), zip]);
  expect(!verifyCrx(huge).ok, 'an implausible declared header size is refused rather than allocated');
  const noProof = Buffer.concat([MAGIC, u32(3), u32(8), Buffer.alloc(8), zip]);
  expect(!verifyCrx(noProof).ok, 'a header carrying no signature proof is refused');

                                                                             
  const zip2 = Buffer.from('PK\x03\x04 crx2 payload');
  const s2 = crypto.createSign('sha256'); s2.update(zip2);
  const sig2 = s2.sign(kp.privateKey);
  const crx2 = Buffer.concat([MAGIC, u32(2), u32(pubDer.length), u32(sig2.length), pubDer, sig2, zip2]);
  const r2 = verifyCrx(crx2);
  expect(r2.ok === true && r2.format === 'crx2', 'a signed CRX2 verifies');
  expect(r2.ok && r2.derivedId === realId, 'CRX2 derives the same id from the same key');
  const crx2Tampered = Buffer.from(crx2);
  crx2Tampered[crx2Tampered.length - 1] ^= 0xff;
  expect(!verifyCrx(crx2Tampered).ok, 'a modified CRX2 payload is refused');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-extension-supply-boundary: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-extension-supply-boundary: PASS (${relative(root, mainPath)}; identity derived from the signing key, verified before extraction)`);
