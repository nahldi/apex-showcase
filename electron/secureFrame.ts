                                                                               
                      
  
                                                                                   
                                                                               
                                                                              
                                                                                 
                                                                                 
                          
  
                                                                           
                                                                                
                                                                                  
                                                                                  
                                                                               
  
                                                                                 
                                                                                   
                                                                                 
                                                                  

import crypto from 'node:crypto';

export const SECURE_FRAME_SCHEMA = 'secure_frame_v1';
export const SECURE_FRAME_VERSION = 1;

                                                                                                 
export type ChannelRole = 'phone-to-desktop' | 'desktop-to-phone';

export type FrameRejection =
  | 'bad_version'
  | 'bad_shape'
  | 'unknown_epoch'
  | 'role_mismatch'
  | 'receiver_mismatch'
  | 'replayed_counter'
  | 'rollback_counter'
  | 'expired'
  | 'auth_failed';

export interface SecureFrame {
  v: number;
  senderDeviceId: string;
  receiverDeviceId: string;
  role: ChannelRole;
  epoch: number;
  counter: number;
                                                                                             
  opId: string;
  expiresAt: number;
  ciphertext: string;
  iv: string;
  tag: string;
}

export interface PeerState {
  epoch: number;
  lastCounter: number;
  revoked?: boolean;
}

export interface VerifyResult {
  ok: boolean;
  reason?: FrameRejection;
  detail?: string;
  payload?: unknown;
  opId?: string;
  counter?: number;
}

const MAX_DEVICE_ID = 128;
const MAX_OP_ID = 128;
const MAX_CIPHERTEXT_B64 = 2 * 1024 * 1024;

   
                                                                               
                                                                                  
                                                                               
   
export function associatedData(frame: Pick<SecureFrame, 'v' | 'senderDeviceId' | 'receiverDeviceId' | 'role' | 'epoch' | 'counter' | 'opId' | 'expiresAt'>): Buffer {
  return Buffer.from(JSON.stringify([
    SECURE_FRAME_SCHEMA,
    frame.v,
    frame.senderDeviceId,
    frame.receiverDeviceId,
    frame.role,
    frame.epoch,
    frame.counter,
    frame.opId,
    frame.expiresAt,
  ]), 'utf8');
}

   
                                                                                  
                                                                               
                                          
   
export function deriveDirectionalKey(pairingSecret: Buffer, role: ChannelRole, epoch: number): Buffer {
                                                                                 
                                                                               
                                                                          
  const derived = crypto.hkdfSync(
    'sha256',
    pairingSecret,
    Buffer.from(`epoch:${epoch}`),
    Buffer.from(`apex/${SECURE_FRAME_SCHEMA}/${role}`),
    32,
  );
  return Buffer.from(derived);
}

export function sealFrame(input: {
  payload: unknown;
  pairingSecret: Buffer;
  senderDeviceId: string;
  receiverDeviceId: string;
  role: ChannelRole;
  epoch: number;
  counter: number;
  opId: string;
  expiresAt: number;
}): SecureFrame {
  const header = {
    v: SECURE_FRAME_VERSION,
    senderDeviceId: input.senderDeviceId,
    receiverDeviceId: input.receiverDeviceId,
    role: input.role,
    epoch: input.epoch,
    counter: input.counter,
    opId: input.opId,
    expiresAt: input.expiresAt,
  };
  const key = deriveDirectionalKey(input.pairingSecret, input.role, input.epoch);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(associatedData(header));
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(input.payload), 'utf8')), cipher.final()]);
  return {
    ...header,
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
}

function shapeOk(frame: unknown): frame is SecureFrame {
  if (!frame || typeof frame !== 'object') return false;
  const f = frame as Record<string, unknown>;
  const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
  const int = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
  return str(f.senderDeviceId, MAX_DEVICE_ID)
    && str(f.receiverDeviceId, MAX_DEVICE_ID)
    && (f.role === 'phone-to-desktop' || f.role === 'desktop-to-phone')
    && int(f.epoch) && int(f.counter)
    && str(f.opId, MAX_OP_ID)
    && Number.isSafeInteger(f.expiresAt)
    && str(f.ciphertext, MAX_CIPHERTEXT_B64)
    && str(f.iv, 64) && str(f.tag, 64);
}

   
                           
  
                                                                            
                                                                                   
                                                                               
                                 
   
export function verifyFrame(input: {
  frame: unknown;
  pairingSecret: Buffer;
  expectedReceiverDeviceId: string;
  expectedRole: ChannelRole;
  peer: PeerState;
  now: number;
}): VerifyResult {
  const { frame, pairingSecret, expectedReceiverDeviceId, expectedRole, peer, now } = input;
  if (!shapeOk(frame)) return { ok: false, reason: 'bad_shape', detail: 'frame is not a well-formed secure_frame_v1' };
  if (frame.v !== SECURE_FRAME_VERSION) return { ok: false, reason: 'bad_version', detail: `unsupported frame version ${frame.v}` };
  if (peer.revoked) return { ok: false, reason: 'unknown_epoch', detail: 'device authority was revoked' };
  if (frame.epoch !== peer.epoch) {
                                                                                 
                                                            
    return { ok: false, reason: 'unknown_epoch', detail: `frame epoch ${frame.epoch} is not the current epoch ${peer.epoch}` };
  }
  if (frame.role !== expectedRole) {
    return { ok: false, reason: 'role_mismatch', detail: `frame role ${frame.role} cannot be accepted on the ${expectedRole} channel` };
  }
  if (frame.receiverDeviceId !== expectedReceiverDeviceId) {
    return { ok: false, reason: 'receiver_mismatch', detail: 'frame was addressed to a different device' };
  }
  if (frame.counter === peer.lastCounter) {
    return { ok: false, reason: 'replayed_counter', detail: `counter ${frame.counter} was already accepted` };
  }
  if (frame.counter < peer.lastCounter) {
    return { ok: false, reason: 'rollback_counter', detail: `counter ${frame.counter} is behind the accepted ${peer.lastCounter}` };
  }
  if (frame.expiresAt <= now) {
    return { ok: false, reason: 'expired', detail: 'frame authority expired' };
  }

  let plaintext: Buffer;
  try {
    const key = deriveDirectionalKey(pairingSecret, frame.role, frame.epoch);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(frame.iv, 'base64'));
    decipher.setAAD(associatedData(frame));
    decipher.setAuthTag(Buffer.from(frame.tag, 'base64'));
    plaintext = Buffer.concat([decipher.update(Buffer.from(frame.ciphertext, 'base64')), decipher.final()]);
  } catch {
                                                                                 
                              
    return { ok: false, reason: 'auth_failed', detail: 'frame failed authentication' };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(plaintext.toString('utf8'));
  } catch {
    return { ok: false, reason: 'bad_shape', detail: 'authenticated payload is not valid JSON' };
  }
  return { ok: true, payload, opId: frame.opId, counter: frame.counter };
}

                                                                               
export function acceptCounter(peer: PeerState, counter: number): PeerState {
  return { ...peer, lastCounter: Math.max(peer.lastCounter, counter) };
}

                                                                     
export function rotateEpoch(peer: PeerState): PeerState {
  return { epoch: peer.epoch + 1, lastCounter: 0, revoked: peer.revoked };
}

                                                                               
                                                                                   
                                                                                  
                                          
export const PEER_SHARE_LIMITS = Object.freeze({
  maxPeerIdLength: 64,
  maxPeers: 8,
  maxPendingSignals: 64,
  maxSignalBytes: 64 * 1024,
  maxConnectionsPerShare: 8,
  maxCreationsPerMinute: 12,
  idleExpiryMs: 15 * 60 * 1000,
});

export function peerShareAdmission(input: {
  peerId: string;
  currentPeers: number;
  pendingSignals: number;
  signalBytes: number;
  creationsThisMinute: number;
}): { ok: boolean; reason?: string } {
  if (!input.peerId || input.peerId.length > PEER_SHARE_LIMITS.maxPeerIdLength) {
    return { ok: false, reason: `peer id must be 1..${PEER_SHARE_LIMITS.maxPeerIdLength} characters` };
  }
  if (input.currentPeers >= PEER_SHARE_LIMITS.maxPeers) return { ok: false, reason: 'peer limit reached' };
  if (input.pendingSignals >= PEER_SHARE_LIMITS.maxPendingSignals) return { ok: false, reason: 'pending signal limit reached' };
  if (input.signalBytes > PEER_SHARE_LIMITS.maxSignalBytes) return { ok: false, reason: 'signal payload too large' };
  if (input.creationsThisMinute >= PEER_SHARE_LIMITS.maxCreationsPerMinute) return { ok: false, reason: 'share creation rate exceeded' };
  return { ok: true };
}
