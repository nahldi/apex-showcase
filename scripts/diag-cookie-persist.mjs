                                                                      
                                                                      
  
                                                                                 
                                                                         
                                                                               
                                                                
                                                                                 
                                                                                 
                                                                                 
                                         
  
                                                                           
                                                                           
                                                                                     
  
                                                                             
                                                                             
import { app, session } from 'electron';

const arg = (k, d) => { const m = process.argv.find((a) => a.startsWith(`--${k}=`)); return m ? m.split('=').slice(1).join('=') : d; };
const PHASE = arg('phase', 'write');
const UD = arg('ud', '');
if (UD) app.setPath('userData', UD);
app.setName('ApexCookieTest');

const PART = 'persist:cab-browser-test';
const MAX_AGE_SEC = 400 * 24 * 60 * 60;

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

                                                                              
                                                                    
function installPromotion(sess) {
  sess.cookies.on('changed', (_e, cookie, cause, removed) => {
    if (removed) return;
    if (cause === 'expired' || cause === 'evicted' || cause === 'expired-overwrite') return;
    if (!cookie.session) return;
    if (!cookie.name.startsWith('keep_')) return;                            
    setOne(sess, {
      name: cookie.name, value: cookie.value, domain: cookie.domain, hostOnly: cookie.hostOnly,
      path: cookie.path, secure: cookie.secure, httpOnly: cookie.httpOnly, sameSite: cookie.sameSite,
      expirationDate: Math.floor(Date.now() / 1000) + MAX_AGE_SEC,
    }).catch((e) => console.log('  promote error', cookie.name, e && e.message));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const ses = session.fromPartition(PART);
  if (PHASE === 'write') {
    installPromotion(ses);
                                                                      
    await setOne(ses, { name: 'keep_sess', value: 'login-token-abc', domain: 'example.com', path: '/', secure: true, httpOnly: true, sameSite: 'lax' });
    await setOne(ses, { name: 'drop_sess', value: 'control-xyz', domain: 'example.com', path: '/', secure: true, httpOnly: true, sameSite: 'lax' });
    await sleep(500);                                   
    const jar = await ses.cookies.get({ domain: 'example.com' });
    const keep = jar.find((c) => c.name === 'keep_sess');
    const drop = jar.find((c) => c.name === 'drop_sess');
    console.log('WRITE phase:');
    console.log('  keep_sess present:', !!keep, '| has expiry (promoted):', !!(keep && keep.expirationDate), keep && keep.expirationDate ? `(+${Math.round((keep.expirationDate - Date.now()/1000)/86400)}d)` : '');
    console.log('  drop_sess present:', !!drop, '| has expiry:', !!(drop && drop.expirationDate), '(expected: session, no expiry)');
    await ses.cookies.flushStore();
    await sleep(200);
    const ok = keep && keep.expirationDate && drop && !drop.expirationDate;
    console.log(ok ? 'WRITE OK (keep promoted, drop still session)' : 'WRITE UNEXPECTED');
    app.exit(ok ? 0 : 3);
  } else {
                                                                      
    const jar = await ses.cookies.get({ domain: 'example.com' });
    const keep = jar.find((c) => c.name === 'keep_sess');
    const drop = jar.find((c) => c.name === 'drop_sess');
    console.log('READ phase (after process restart):');
    console.log('  cookies for example.com:', jar.map((c) => c.name).join(', ') || '(none)');
    console.log('  keep_sess (promoted) survived:', !!keep, keep ? `value="${keep.value}"` : '');
    console.log('  drop_sess (session) survived:', !!drop, '(expected: GONE)');
    const pass = !!keep && !drop;
    console.log(pass ? 'READ PASS: promoted login persisted across restart; un-promoted session cookie dropped' : 'READ FAIL');
    app.exit(pass ? 0 : 4);
  }
}).catch((e) => { console.error('ERR', e); app.exit(9); });
