                                                                                
                                                      
                                                                                   
                                                                                  
                                                                                    
                                                         
                                                                                     
import fs from 'node:fs';
const F = 'electron/main.ts';
let s = fs.readFileSync(F, 'utf8');

const OLD = `async function getPortalAccessToken(): Promise<string | null> {
  if (portalAccessCache && portalAccessCache.expMs - 5 * 60_000 > Date.now()) return portalAccessCache.token;
  const rt = readPortalRefreshToken();
  if (!rt) return null;
  try {
    const j = await portalSupabaseToken('refresh_token', { refresh_token: rt });
    if (j?.refresh_token) writePortalRefreshToken(j.refresh_token); // rotation
    if (!j?.access_token) return null;
    portalAccessCache = { token: j.access_token, expMs: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
    return portalAccessCache.token;
  } catch { return null; }
}`;

const NEW = `let portalRefreshInFlight: Promise<string | null> | null = null;
async function getPortalAccessToken(): Promise<string | null> {
  if (portalAccessCache && portalAccessCache.expMs - 5 * 60_000 > Date.now()) return portalAccessCache.token;
  // Singleton in-flight refresh. Supabase ROTATES the refresh_token on every use,
  // so two concurrent callers (mobilePortal reconnect + a status probe) must NOT
  // both POST it — the 2nd would 401 "Already Used" and strand the desktop offline.
  if (!portalRefreshInFlight) {
    portalRefreshInFlight = (async (): Promise<string | null> => {
      const rt = readPortalRefreshToken();
      if (!rt) return null;
      try {
        const j = await portalSupabaseToken('refresh_token', { refresh_token: rt });
        if (j?.refresh_token) writePortalRefreshToken(j.refresh_token); // rotation
        if (!j?.access_token) return null;
        portalAccessCache = { token: j.access_token, expMs: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
        return portalAccessCache.token;
      } catch (e) {
        // Only a genuinely DEAD refresh token means "signed out". A transient
        // network/5xx blip must NOT clear credentials or strand us offline: keep the
        // RT + hand back the cached token if still valid, else null so reconnect retries.
        const msg = e instanceof Error ? e.message : String(e);
        const dead = /invalid[_ ]?grant|already used|invalid refresh|refresh[_ ]?token[_ ]?not[_ ]?found|user[_ ]?not[_ ]?found/i.test(msg);
        if (dead) { writePortalRefreshToken(''); portalAccessCache = null; return null; }
        return portalAccessCache && portalAccessCache.expMs > Date.now() ? portalAccessCache.token : null;
      } finally {
        portalRefreshInFlight = null;
      }
    })();
  }
  return portalRefreshInFlight;
}`;

const n = s.split(OLD).length - 1;
if (n === 0) {
  if (s.includes('portalRefreshInFlight')) { console.log('[portal-fix] already applied — no-op'); process.exit(0); }
  console.error('[portal-fix] ANCHOR NOT FOUND — main.ts getPortalAccessToken changed; re-inspect before patching.');
  process.exit(1);
}
if (n > 1) { console.error('[portal-fix] anchor matched ' + n + 'x — ambiguous, aborting.'); process.exit(1); }
s = s.replace(OLD, NEW);
fs.writeFileSync(F, s);
console.log('[portal-fix] applied — getPortalAccessToken hardened (singleton + transient/dead classification).');
