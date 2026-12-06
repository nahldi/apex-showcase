                                                                           
                                                                        
                                                                              
                                                              
  
                                                                               
                                                                          
                                              
                                       
                                                                          
                                                                          
                                                                               
                                                                      
                                                                               
                                                                             
                                        

type AnyCookie = Record<string, unknown>;

const SAME_SITE: Record<string, 'no_restriction' | 'lax' | 'strict' | 'unspecified'> = {
  none: 'no_restriction',
  no_restriction: 'no_restriction',
  lax: 'lax',
  strict: 'strict',
  unspecified: 'unspecified',
  '': 'unspecified',
};

export interface CookieSetResult {
  name: string;
  ok: boolean;
  reason?: string;
}

                                                                             
                                                            
export async function setOneCookieIntoSession(ses: Electron.Session, r: AnyCookie): Promise<void> {
  const name = String(r.name ?? '');
  if (!name) throw new Error('cookie missing name');

  const rawDomain = String(r.domain ?? '');
  const host = rawDomain.replace(/^\./, '');
  if (!host && !r.url) throw new Error('cookie missing domain/url');
  const path = r.path ? String(r.path) : '/';

  const isHostPrefix = name.startsWith('__Host-');
  const isSecurePrefix = name.startsWith('__Secure-');
                                                                                
                                                                           
  const hostOnly = r.hostOnly === true || (!!rawDomain && !rawDomain.startsWith('.'));

  const sameSite = SAME_SITE[String(r.sameSite ?? r.same_site ?? '').toLowerCase()] ?? 'unspecified';
                                                                                 
                                                                             
  const secure = !!r.secure || isHostPrefix || isSecurePrefix || sameSite === 'no_restriction';
  const scheme = secure ? 'https' : 'http';
  const urlPath = path.startsWith('/') ? path : `/${path}`;
  const url = (r.url as string) || `${scheme}://${host}${urlPath}`;

  const details: Electron.CookiesSetDetails = { url, name, value: String(r.value ?? '') };

  if (isHostPrefix) {
                                                                         
    details.path = '/';
    details.secure = true;
  } else {
    if (!hostOnly && rawDomain) details.domain = rawDomain;                               
    details.path = path;
    details.secure = secure;
  }

  if (r.httpOnly != null || r.http_only != null) details.httpOnly = !!(r.httpOnly ?? r.http_only);
                                                                                 
                                                                            
  const exp = r.expirationDate ?? r.expires;
  if (exp != null && Number.isFinite(Number(exp)) && Number(exp) > 0) details.expirationDate = Number(exp);
  if (sameSite) details.sameSite = sameSite;

  await ses.cookies.set(details);
}

                                                                                 
                                                                
export async function importCookieJar(
  ses: Electron.Session,
  jar: AnyCookie[],
): Promise<{ imported: number; failed: number; results: CookieSetResult[] }> {
  let imported = 0;
  let failed = 0;
  const results: CookieSetResult[] = [];
  for (const c of jar) {
    const name = String(c.name ?? '');
    try {
      await setOneCookieIntoSession(ses, c);
      imported++;
      results.push({ name, ok: true });
    } catch (e) {
      failed++;
      results.push({ name, ok: false, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  try {
    await ses.cookies.flushStore();
  } catch {
         
  }
  return { imported, failed, results };
}
