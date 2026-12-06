                                                                
  
                                                                      
                                       
                        
                                                        
                                                             
  
                                                                              
                                                                            

export type Env = {
  SUPABASE_PROJECT_URL?: string;
  SUPABASE_JWKS_URL?: string;
};

type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string };

                                                                                
                                                                  
let jwksCache: { url: string; keys: Jwk[]; fetchedAt: number } | null = null;
let jwksFetchInFlight: { url: string; promise: Promise<Jwk[]> } | null = null;
let lastForcedRefresh: { url: string; at: number } | null = null;
const JWKS_TTL_MS = 10 * 60 * 1000;          
const JWKS_FORCE_REFRESH_COOLDOWN_MS = 30_000;
const JWKS_FETCH_TIMEOUT_MS = 5_000;

function b64urlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = (s + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlToString(s: string): string {
  return new TextDecoder().decode(b64urlToBytes(s));
}

function jwksUrl(env: Env): string {
  if (env.SUPABASE_JWKS_URL) return env.SUPABASE_JWKS_URL;
  if (env.SUPABASE_PROJECT_URL) {
    const base = env.SUPABASE_PROJECT_URL.replace(/\/+$/, "");
    return `${base}/auth/v1/.well-known/jwks.json`;
  }
  throw new Error("no SUPABASE_JWKS_URL or SUPABASE_PROJECT_URL configured");
}

function expectedIssuer(env: Env): string | null {
  if (env.SUPABASE_PROJECT_URL) {
    const base = env.SUPABASE_PROJECT_URL.replace(/\/+$/, "");
    return `${base}/auth/v1`;
  }
  return null;
}

async function getJwks(env: Env, force = false): Promise<Jwk[]> {
  const url = jwksUrl(env);
  const now = Date.now();
  const cached = jwksCache && jwksCache.url === url ? jwksCache : null;
  if (
    !force &&
    cached &&
    now - cached.fetchedAt < JWKS_TTL_MS
  ) {
    return cached.keys;
  }
  if (jwksFetchInFlight?.url === url) return jwksFetchInFlight.promise;
  if (
    force
    && cached
    && lastForcedRefresh?.url === url
    && now - lastForcedRefresh.at < JWKS_FORCE_REFRESH_COOLDOWN_MS
  ) {
    return cached.keys;
  }
  if (force) lastForcedRefresh = { url, at: now };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), JWKS_FETCH_TIMEOUT_MS);
  const promise = (async () => {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
      if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
      const body = (await res.json()) as { keys?: Jwk[] };
      const keys = Array.isArray(body.keys) ? body.keys : [];
      if (keys.length === 0) throw new Error("JWKS has no keys");
      jwksCache = { url, keys, fetchedAt: Date.now() };
      return keys;
    } catch (error) {
      if (controller.signal.aborted) throw new Error("JWKS fetch timed out");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  })();
  jwksFetchInFlight = { url, promise };
  try {
    return await promise;
  } finally {
    if (jwksFetchInFlight?.promise === promise) jwksFetchInFlight = null;
  }
}

function algParams(alg: string): {
  importAlgo: { name: string; hash?: string; namedCurve?: string };
  verifyAlgo: { name: string; hash?: string };
} {
  if (alg === "RS256") {
    return {
      importAlgo: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      verifyAlgo: { name: "RSASSA-PKCS1-v1_5" },
    };
  }
  if (alg === "ES256") {
    return {
      importAlgo: { name: "ECDSA", namedCurve: "P-256" },
      verifyAlgo: { name: "ECDSA", hash: "SHA-256" },
    };
  }
  throw new Error(`unsupported alg: ${alg}`);
}

async function importKey(jwk: Jwk, alg: string): Promise<CryptoKey> {
  const { importAlgo } = algParams(alg);
  return crypto.subtle.importKey("jwk", jwk, importAlgo, false, ["verify"]);
}

                                                                                 
export type VerifiedClaims = { sub: string; exp: number };

   
                                                                          
                                                                                        
   
export async function verifySupabaseJwt(token: string, env: Env): Promise<string> {
  return (await verifySupabaseJwtClaims(token, env)).sub;
}

   
                                                                                
                                                                                 
                                   
   
export async function verifySupabaseJwtClaims(token: string, env: Env): Promise<VerifiedClaims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("malformed JWT");
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(b64urlToString(headerB64)) as {
    alg?: string;
    kid?: string;
    typ?: string;
  };
  const payload = JSON.parse(b64urlToString(payloadB64)) as {
    sub?: string;
    exp?: number;
    iss?: string;
    aud?: string;
  };

  const alg = header.alg || "";
  if (alg !== "RS256" && alg !== "ES256") {
    throw new Error(`unsupported or missing alg: ${alg || "(none)"}`);
  }

                                                 
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp < nowSec - 30) {
    throw new Error("token expired");
  }

                                                  
                                                                                   
                                                                                     
                                                                            
  const wantIss = expectedIssuer(env);
  if (wantIss && payload.iss !== wantIss) {
    throw new Error("issuer mismatch");
  }

  if (!payload.sub || typeof payload.sub !== "string") {
    throw new Error("no sub claim");
  }

  const signed = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const sig = b64urlToBytes(sigB64);
  const { verifyAlgo } = algParams(alg);

                                                                                     
  for (const force of [false, true]) {
    const keys = await getJwks(env, force);
    const candidates = header.kid
      ? keys.filter((k) => !k.kid || k.kid === header.kid)
      : keys;
    for (const jwk of candidates.length ? candidates : keys) {
      try {
        const key = await importKey(jwk, alg);
        const ok = await crypto.subtle.verify(verifyAlgo, key, sig, signed);
        if (ok) return { sub: payload.sub, exp: payload.exp as number };
      } catch {
                       
      }
    }
    if (force) break;
  }

  throw new Error("signature verification failed");
}
