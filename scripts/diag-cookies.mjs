                                                                   
                                                                                
                                                                               
                                                                              
                                             
import { app, session } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

app.setName('Apex');
const liveUserData = path.join(app.getPath('appData'), 'Apex');
const ownsIsolatedUserData = !process.env.APEX_DIAG_USER_DATA;
const isolatedUserData = path.resolve(
  process.env.APEX_DIAG_USER_DATA || fs.mkdtempSync(path.join(os.tmpdir(), 'apex-diag-cookies-')),
);
if (isolatedUserData === path.resolve(liveUserData)) {
  throw new Error('APEX_DIAG_USER_DATA must never be the live Apex userData directory');
}
fs.mkdirSync(isolatedUserData, { recursive: true });
app.setPath('userData', isolatedUserData);
app.on('will-quit', () => {
  if (ownsIsolatedUserData) {
    try { fs.rmSync(isolatedUserData, { recursive: true, force: true }); } catch {}
  }
});

const SAME_SITE = { none: 'no_restriction', no_restriction: 'no_restriction', lax: 'lax', strict: 'strict', unspecified: 'unspecified', '': 'unspecified' };

async function setOne(ses, r) {
  const name = String(r.name ?? '');
  if (!name) throw new Error('missing name');
  const rawDomain = String(r.domain ?? '');
  const host = rawDomain.replace(/^\./, '');
  const path = r.path ? String(r.path) : '/';
  const isHostPrefix = name.startsWith('__Host-');
  const isSecurePrefix = name.startsWith('__Secure-');
  const hostOnly = r.hostOnly === true || (!!rawDomain && !rawDomain.startsWith('.'));
  const sameSite = SAME_SITE[String(r.sameSite ?? '').toLowerCase()] ?? 'unspecified';
  const secure = !!r.secure || isHostPrefix || isSecurePrefix || sameSite === 'no_restriction';
  const scheme = secure ? 'https' : 'http';
  const urlPath = path.startsWith('/') ? path : `/${path}`;
  const url = r.url || `${scheme}://${host}${urlPath}`;
  const details = { url, name, value: String(r.value ?? '') };
  if (isHostPrefix) { details.path = '/'; details.secure = true; }
  else { if (!hostOnly && rawDomain) details.domain = rawDomain; details.path = path; details.secure = secure; }
  if (r.httpOnly != null) details.httpOnly = !!r.httpOnly;
  const exp = r.expirationDate ?? r.expires;
  if (exp != null && Number.isFinite(Number(exp)) && Number(exp) > 0) details.expirationDate = Number(exp);
  if (sameSite) details.sameSite = sameSite;
  await ses.cookies.set(details);
}

const future = Math.floor(Date.now() / 1000) + 86400 * 30;
                                                     
const JAR = [
  { name: 'SID', value: 'fakeSID', domain: '.google.com', path: '/', secure: false, httpOnly: false, sameSite: 'unspecified', expirationDate: future, hostOnly: false },
  { name: 'HSID', value: 'fakeHSID', domain: '.google.com', path: '/', secure: false, httpOnly: true, sameSite: 'unspecified', expirationDate: future, hostOnly: false },
  { name: '__Secure-1PSID', value: 'fake1PSID', domain: '.google.com', path: '/', secure: true, httpOnly: true, sameSite: 'no_restriction', expirationDate: future, hostOnly: false },
  { name: 'SAPISID', value: 'fakeSAPISID', domain: '.google.com', path: '/', secure: true, httpOnly: false, sameSite: 'unspecified', expirationDate: future, hostOnly: false },
  { name: '__Host-GAPS', value: 'fakeGAPS', domain: 'accounts.google.com', path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: future, hostOnly: true },
  { name: 'OSID', value: 'fakeOSID', domain: 'accounts.google.com', path: '/', secure: true, httpOnly: true, sameSite: 'unspecified', expirationDate: future, hostOnly: true },
  { name: 'SIDCC', value: 'fakeSIDCC', domain: '.google.com', path: '/', secure: false, httpOnly: false, sameSite: 'lax', expirationDate: future, hostOnly: false },
];

app.whenReady().then(async () => {
  const ses = session.fromPartition(`apex-diag-cookies-${process.pid}`);
  const results = [];
  for (const c of JAR) {
    try { await setOne(ses, c); results.push({ name: c.name, ok: true }); }
    catch (e) { results.push({ name: c.name, ok: false, reason: e && e.message }); }
  }
  await ses.cookies.flushStore().catch(() => {});
  console.log('SET RESULTS:');
  for (const r of results) console.log(' ', r.ok ? 'OK  ' : 'FAIL', r.name, r.reason ? `- ${r.reason}` : '');
                                    
  const got = await ses.cookies.get({ domain: 'google.com' });
  console.log(`READBACK google.com: ${got.length} cookies ->`, got.map((c) => c.name).join(', '));
  const gotAcct = await ses.cookies.get({ domain: 'accounts.google.com' });
  console.log(`READBACK accounts.google.com: ${gotAcct.length} ->`, gotAcct.map((c) => c.name).join(', '));
  app.exit(0);
});
