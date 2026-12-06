                                                                            
                                                                               
                                                                        
                                                                                
                                      
  
                                                                            
                                                                                 
                                                                                 
                                                                                 
                                                      
  
                                                                        
                                                                                 
                                                   

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';

export interface PgpCtx {
  workspaceDir?: string;
}

interface PResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  error?: string;
}

function keysDir(ctx: PgpCtx): string {
  const ws = ctx.workspaceDir && ctx.workspaceDir.trim() ? path.resolve(ctx.workspaceDir) : os.tmpdir();
  return path.join(ws, '.elxr', 'pgp');
}

function fingerprint(publicKeyPem: string): string {
  const der = crypto.createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
}

function gpgAvailable(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('gpg', ['--version'], { timeout: 5000 }, (err, stdout) => {
      if (err) resolve(null);
      else resolve(String(stdout).split(/\r?\n/)[0] || 'gpg');
    });
  });
}

async function doStatus(_input: Record<string, unknown>, ctx: PgpCtx): Promise<PResult> {
  const gpg = await gpgAvailable();
  let keys: string[] = [];
  try {
    keys = (await fsp.readdir(keysDir(ctx))).filter((f) => f.endsWith('.pub.pem')).map((f) => f.replace(/\.pub\.pem$/, ''));
  } catch {
         
  }
  return {
    ok: true,
    summary: `${keys.length} key(s); system gpg ${gpg ? 'available' : 'NOT installed'}`,
    data: {
      keys,
      gpg_available: !!gpg,
      gpg_version: gpg,
      note: gpg
        ? 'System gpg is available for true OpenPGP vendor interop (passthrough actions can be added).'
        : 'For RFC4880 OpenPGP keyed to a vendor GPG key, install Gpg4win. This module does self-contained crypto meanwhile.',
    },
  };
}

async function loadKey(ctx: PgpCtx, name: string, kind: 'pub' | 'key'): Promise<string | null> {
  try {
    return await fsp.readFile(path.join(keysDir(ctx), `${name}.${kind}.pem`), 'utf-8');
  } catch {
    return null;
  }
}

async function doKeygen(input: Record<string, unknown>, ctx: PgpCtx): Promise<PResult> {
  const name = String(input.name || 'default').replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 3072,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const dir = keysDir(ctx);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, `${name}.pub.pem`), publicKey, { mode: 0o600 });
  await fsp.writeFile(path.join(dir, `${name}.key.pem`), privateKey, { mode: 0o600 });
  return {
    ok: true,
    summary: `generated RSA-3072 key '${name}' (fingerprint ${fingerprint(publicKey).slice(0, 16)})`,
    data: { name, fingerprint: fingerprint(publicKey), public_key: publicKey },
  };
}

async function doSign(input: Record<string, unknown>, ctx: PgpCtx): Promise<PResult> {
  const text = String(input.text ?? '');
  if (!text) return { ok: false, summary: 'refused', data: {}, error: 'text required' };
  const name = String(input.key || 'default');
  const priv = await loadKey(ctx, name, 'key');
  if (!priv) return { ok: false, summary: 'no key', data: {}, error: `no private key '${name}' (run keygen first)` };
  const sig = crypto.sign('sha256', Buffer.from(text, 'utf-8'), { key: priv, padding: crypto.constants.RSA_PKCS1_PSS_PADDING });
  const pub = await loadKey(ctx, name, 'pub');
  return {
    ok: true,
    summary: `signed ${text.length} chars with '${name}'`,
    data: { signature: sig.toString('base64'), algo: 'RSA-PSS-SHA256', key: name, fingerprint: pub ? fingerprint(pub) : null },
  };
}

async function doVerify(input: Record<string, unknown>, ctx: PgpCtx): Promise<PResult> {
  const text = String(input.text ?? '');
  const signature = String(input.signature ?? '');
  if (!text || !signature) return { ok: false, summary: 'refused', data: {}, error: 'text and signature required' };
  let pub = input.public_key ? String(input.public_key) : null;
  if (!pub) pub = await loadKey(ctx, String(input.key || 'default'), 'pub');
  if (!pub) return { ok: false, summary: 'no key', data: {}, error: 'provide public_key or a stored key name' };
  let valid = false;
  try {
    valid = crypto.verify('sha256', Buffer.from(text, 'utf-8'), { key: pub, padding: crypto.constants.RSA_PKCS1_PSS_PADDING }, Buffer.from(signature, 'base64'));
  } catch (e) {
    return { ok: false, summary: 'verify error', data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true, summary: valid ? 'signature VALID' : 'signature INVALID', data: { valid, fingerprint: fingerprint(pub) } };
}

                                                                           
async function doEncrypt(input: Record<string, unknown>, ctx: PgpCtx): Promise<PResult> {
  const text = String(input.text ?? '');
  if (!text) return { ok: false, summary: 'refused', data: {}, error: 'text required' };
  let pub = input.public_key ? String(input.public_key) : null;
  if (!pub) pub = await loadKey(ctx, String(input.recipient || input.key || 'default'), 'pub');
  if (!pub) return { ok: false, summary: 'no key', data: {}, error: 'provide public_key or a stored recipient key name' };
  const dataKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', dataKey, iv);
  const ct = Buffer.concat([cipher.update(Buffer.from(text, 'utf-8')), cipher.final()]);
  const tag = cipher.getAuthTag();
  const wrappedKey = crypto.publicEncrypt({ key: pub, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, dataKey);
  const envelope = {
    v: 1,
    alg: 'RSA-OAEP-256+AES-256-GCM',
    key: wrappedKey.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  };
  return { ok: true, summary: `encrypted ${text.length} chars to fingerprint ${fingerprint(pub).slice(0, 16)}`, data: { envelope: Buffer.from(JSON.stringify(envelope)).toString('base64') } };
}

async function doDecrypt(input: Record<string, unknown>, ctx: PgpCtx): Promise<PResult> {
  const envB64 = String(input.envelope ?? '');
  if (!envB64) return { ok: false, summary: 'refused', data: {}, error: 'envelope required' };
  const priv = await loadKey(ctx, String(input.key || 'default'), 'key');
  if (!priv) return { ok: false, summary: 'no key', data: {}, error: `no private key '${String(input.key || 'default')}'` };
  let env: { key: string; iv: string; tag: string; ct: string };
  try {
    env = JSON.parse(Buffer.from(envB64, 'base64').toString('utf-8'));
  } catch {
    return { ok: false, summary: 'bad envelope', data: {}, error: 'envelope is not valid base64 JSON' };
  }
  try {
    const dataKey = crypto.privateDecrypt({ key: priv, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(env.key, 'base64'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', dataKey, Buffer.from(env.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
    const pt = Buffer.concat([decipher.update(Buffer.from(env.ct, 'base64')), decipher.final()]);
    return { ok: true, summary: 'decrypted', data: { text: pt.toString('utf-8') } };
  } catch (e) {
    return { ok: false, summary: 'decrypt failed', data: {}, error: e instanceof Error ? e.message : String(e) };
  }
}

async function doExport(input: Record<string, unknown>, ctx: PgpCtx): Promise<PResult> {
  const name = String(input.name || input.key || 'default');
  const pub = await loadKey(ctx, name, 'pub');
  if (!pub) return { ok: false, summary: 'no key', data: {}, error: `no key '${name}'` };
  return { ok: true, summary: `public key '${name}'`, data: { name, fingerprint: fingerprint(pub), public_key: pub } };
}

export const ELXRPGP_TOOL_DEFS = [
  {
    name: 'elxr_pgp',
    description:
      "Sign / verify / encrypt / decrypt for disclosure comms, self-contained (Node crypto, no deps). Actions: 'status' (list keys + whether system gpg is installed for OpenPGP vendor interop), 'keygen' (RSA-3072 keypair stored under the workspace .elxr/pgp; returns the PUBLIC key + fingerprint, never the private key), 'export' (a stored public key), 'sign' (RSA-PSS detached signature over text), 'verify' (check text+signature against a public_key or stored key), 'encrypt' (hybrid RSA-OAEP+AES-256-GCM to a recipient public_key/stored key; returns a base64 envelope), 'decrypt' (open an envelope with a stored private key). For true RFC4880 OpenPGP to a vendor's GPG key, install Gpg4win (status reports availability).",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'keygen', 'export', 'sign', 'verify', 'encrypt', 'decrypt'] },
        name: { type: 'string', description: 'keygen/export: key name (default "default").' },
        key: { type: 'string', description: 'sign/decrypt: stored key name to use.' },
        recipient: { type: 'string', description: 'encrypt: stored recipient key name.' },
        public_key: { type: 'string', description: 'verify/encrypt: a PEM public key (alternative to a stored name).' },
        text: { type: 'string', description: 'sign/verify/encrypt: the message.' },
        signature: { type: 'string', description: 'verify: base64 signature from sign.' },
        envelope: { type: 'string', description: 'decrypt: base64 envelope from encrypt.' },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRPGP_TOOL_NAMES: Set<string> = new Set(ELXRPGP_TOOL_DEFS.map((t) => t.name as string));

export async function runElxrPgpTool(name: string, input: Record<string, unknown>, ctx: PgpCtx): Promise<string> {
  let r: PResult;
  try {
    if (name !== 'elxr_pgp') {
      r = { ok: false, summary: `unknown tool ${name}`, data: {}, error: `unknown pgp tool ${name}` };
    } else {
      const action = String(input.action || '');
      if (action === 'status') r = await doStatus(input, ctx);
      else if (action === 'keygen') r = await doKeygen(input, ctx);
      else if (action === 'export') r = await doExport(input, ctx);
      else if (action === 'sign') r = await doSign(input, ctx);
      else if (action === 'verify') r = await doVerify(input, ctx);
      else if (action === 'encrypt') r = await doEncrypt(input, ctx);
      else if (action === 'decrypt') r = await doDecrypt(input, ctx);
      else r = { ok: false, summary: 'unknown action', data: {}, error: `unknown action '${action}'` };
    }
  } catch (e) {
    r = { ok: false, summary: `${name} crashed`, data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(r, null, 2);
}
