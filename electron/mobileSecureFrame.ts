import {
  createCipheriv,
  createECDH,
  createHash,
  createPublicKey,
  hkdfSync,
  randomBytes,
  randomUUID,
  verify,
} from 'node:crypto';
import {
  sealFrame,
  verifyFrame,
  type ChannelRole,
  type SecureFrame,
} from './secureFrame.js';

export interface MobileRelayTicket {
  ticket: string;
  expiresAt: number;
  epoch: number;
  desktopDeviceId: string;
  phoneDeviceId: string;
}

export interface MobilePairingGrant {
  epoch: number;
  desktopDeviceId: string;
  phoneDeviceId: string;
  desktopExchangePublicKey: string;
}

export interface MobilePairingOffer {
  requestId: string;
  desktopPublicKey: string;
  code: string;
  encryptGrant(grant: MobilePairingGrant): { iv: string; ciphertext: string };
}

export interface OpenedMobileFrame {
  payload: unknown;
  senderDeviceId: string;
  clientId?: string;
}

const DEVICE_ID = /^[A-Za-z0-9._-]{8,128}$/;
const RELAY_TICKET = /^[a-f0-9]{64}\.[A-Za-z0-9_-]{40,96}$/;

function decodeBase64Url(value: string): Buffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - normalized.length % 4) % 4);
  return Buffer.from(normalized + padding, 'base64');
}

export function normalizeP256PrivateKey(value: Buffer): Buffer {
  if (!Buffer.isBuffer(value) || value.length < 1 || value.length > 32) {
    throw new Error('invalid P-256 private key');
  }
  if (value.length === 32) return Buffer.from(value);
  const normalized = Buffer.alloc(32);
  value.copy(normalized, 32 - value.length);
  return normalized;
}

function pairingGrantKey(sharedSecret: Buffer, requestId: string): Buffer {
  return Buffer.from(hkdfSync(
    'sha256',
    sharedSecret,
    Buffer.from(requestId, 'utf8'),
    Buffer.from('apex/mobile-pair-grant/v1', 'utf8'),
    32,
  ));
}

function pairingCode(sharedSecret: Buffer, requestId: string): string {
  const digest = createHash('sha256')
    .update('apex/mobile-pair-code/v1\0', 'utf8')
    .update(requestId, 'utf8')
    .update(sharedSecret)
    .digest();
  return String(digest.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

export function createMobilePairingOffer(clientPublicKey: string, requestId = randomUUID()): MobilePairingOffer {
  const clientPublic = decodeBase64Url(clientPublicKey);
  if (clientPublic.length !== 65 || clientPublic[0] !== 4) throw new Error('invalid phone pairing key');
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const sharedSecret = ecdh.computeSecret(clientPublic);
  const key = pairingGrantKey(sharedSecret, requestId);
  return {
    requestId,
    desktopPublicKey: ecdh.getPublicKey().toString('base64url'),
    code: pairingCode(sharedSecret, requestId),
    encryptGrant(grant) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(requestId, 'utf8'));
      const encrypted = Buffer.concat([
        cipher.update(Buffer.from(JSON.stringify(grant), 'utf8')),
        cipher.final(),
        cipher.getAuthTag(),
      ]);
      return { iv: iv.toString('base64url'), ciphertext: encrypted.toString('base64url') };
    },
  };
}

export function mobilePairingProofPayload(input: {
  nonce: string;
  clientId: string;
  epoch: number;
  desktopDeviceId: string;
}): Buffer {
  return Buffer.from(JSON.stringify([
    'apex/mobile-device-proof/v2',
    input.nonce,
    input.clientId,
    input.epoch,
    input.desktopDeviceId,
  ]), 'utf8');
}

export function verifyMobilePairingProof(
  input: Parameters<typeof mobilePairingProofPayload>[0] & {
    deviceSigningPublicKey: string;
    proof: string;
  },
): boolean {
  try {
    const raw = decodeBase64Url(input.deviceSigningPublicKey);
    if (raw.length !== 65 || raw[0] !== 4) return false;
    const x = raw.subarray(1, 33).toString('base64url');
    const y = raw.subarray(33, 65).toString('base64url');
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' });
    return verify(
      'sha256',
      mobilePairingProofPayload(input),
      { key, dsaEncoding: 'ieee-p1363' },
      decodeBase64Url(input.proof),
    );
  } catch { return false; }
}

export function relayTicketUrl(relayUrl: string): string {
  const parsed = new URL(relayUrl);
  if (parsed.protocol === 'wss:') parsed.protocol = 'https:';
  else if (parsed.protocol === 'ws:') parsed.protocol = 'http:';
  else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('relay URL must use WSS or HTTPS');
  parsed.pathname = '/ticket';
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

export async function mintMobileRelayTicket(input: {
  relayUrl: string;
  accessToken: string;
  role: 'agent' | 'client';
  clientId?: string;
  device?: string;
  fetchImpl?: typeof fetch;
}): Promise<MobileRelayTicket> {
  const fetcher = input.fetchImpl || fetch;
  const response = await fetcher(relayTicketUrl(input.relayUrl), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      role: input.role,
      ...(input.clientId ? { clientId: input.clientId } : {}),
      ...(input.device ? { device: input.device } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`relay ticket request failed (${response.status})`);
  const value = await response.json() as Partial<MobileRelayTicket>;
  if (!RELAY_TICKET.test(String(value.ticket || ''))
      || !Number.isSafeInteger(value.expiresAt) || Number(value.expiresAt) <= Date.now()
      || !Number.isSafeInteger(value.epoch) || Number(value.epoch) <= 0
      || !DEVICE_ID.test(String(value.desktopDeviceId || ''))
      || !DEVICE_ID.test(String(value.phoneDeviceId || ''))) {
    throw new Error('relay returned an invalid secure ticket');
  }
  return {
    ticket: String(value.ticket),
    expiresAt: Number(value.expiresAt),
    epoch: Number(value.epoch),
    desktopDeviceId: String(value.desktopDeviceId),
    phoneDeviceId: String(value.phoneDeviceId),
  };
}

   
                                                                                 
                                                                                 
                                                                              
                                                                           
   
export class MobileSecureFrameChannel {
  private readonly pairingSecret: Buffer;
  private readonly epoch: number;
  private readonly localDeviceId: string;
  private readonly sendRole: ChannelRole;
  private readonly receiveRole: ChannelRole;
  private readonly acceptedCounters: Map<string, number>;
  private sendCounter = Date.now() * 1_000;

  constructor(
    ticket: MobileRelayTicket,
    side: 'desktop' | 'phone',
    pairingSecret: Buffer | string,
    acceptedCounters: Map<string, number> = new Map(),
  ) {
    this.pairingSecret = Buffer.isBuffer(pairingSecret)
      ? Buffer.from(pairingSecret)
      : decodeBase64Url(String(pairingSecret || ''));
    if (this.pairingSecret.length !== 32) throw new Error('mobile device pairing is required');
    this.epoch = ticket.epoch;
    this.localDeviceId = side === 'desktop' ? ticket.desktopDeviceId : ticket.phoneDeviceId;
    this.sendRole = side === 'desktop' ? 'desktop-to-phone' : 'phone-to-desktop';
    this.receiveRole = side === 'desktop' ? 'phone-to-desktop' : 'desktop-to-phone';
    this.acceptedCounters = acceptedCounters;
  }

  seal(payload: unknown, receiverDeviceId: string, clientId?: string): string {
    this.sendCounter = Math.max(this.sendCounter + 1, Date.now() * 1_000);
    const secured = sealFrame({
      payload,
      pairingSecret: this.pairingSecret,
      senderDeviceId: this.localDeviceId,
      receiverDeviceId,
      role: this.sendRole,
      epoch: this.epoch,
      counter: this.sendCounter,
      opId: payload && typeof payload === 'object' && typeof (payload as { id?: unknown }).id === 'string'
        ? String((payload as { id: string }).id).slice(0, 128)
        : randomUUID(),
      expiresAt: Date.now() + 60_000,
    });
    return JSON.stringify(clientId ? { ...secured, clientId } : secured);
  }

  open(raw: unknown, acceptedReceivers: readonly string[]): OpenedMobileFrame | null {
    let envelope: unknown;
    try { envelope = JSON.parse(typeof raw === 'string' ? raw : ''); }
    catch { return null; }
    if (!envelope || typeof envelope !== 'object') return null;
    const outer = envelope as Partial<SecureFrame> & { clientId?: unknown };
    const receiver = String(outer.receiverDeviceId || '');
    if (!acceptedReceivers.includes(receiver)) return null;
    const sender = String(outer.senderDeviceId || '');
    if (!DEVICE_ID.test(sender)) return null;
    const peer = { epoch: this.epoch, lastCounter: this.acceptedCounters.get(sender) || 0 };
    const opened = verifyFrame({
      frame: envelope,
      pairingSecret: this.pairingSecret,
      expectedReceiverDeviceId: receiver,
      expectedRole: this.receiveRole,
      peer,
      now: Date.now(),
    });
    if (!opened.ok || opened.counter == null) return null;
    this.acceptedCounters.set(sender, Math.max(peer.lastCounter, opened.counter));
    return {
      payload: opened.payload,
      senderDeviceId: sender,
      ...(typeof outer.clientId === 'string' ? { clientId: outer.clientId } : {}),
    };
  }
}
