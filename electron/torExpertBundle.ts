import { timingSafeEqual } from 'node:crypto';

export const TOR_BROWSER_DEVELOPERS_SIGNING_KEY = 'EF6E286DDA85EA2A4BA7DE684E2C6E8793298290' as const;
export const TOR_EXPERT_BUNDLE_SHA256 = '6ac067402c7b4a3dc37887ed3754b3914b67fdc220c966190683e9ccf91abf0f' as const;

const archiveBase = 'https://archive.torproject.org/tor-package-archive/torbrowser/15.0.19';

export const TOR_EXPERT_BUNDLE = Object.freeze({
  bundleVersion: '15.0.19',
  torVersion: '0.4.9.11',
  archiveFile: 'tor-expert-bundle-windows-x86_64-15.0.19.tar.gz',
  archiveUrl: `${archiveBase}/tor-expert-bundle-windows-x86_64-15.0.19.tar.gz`,
  signatureUrl: `${archiveBase}/tor-expert-bundle-windows-x86_64-15.0.19.tar.gz.asc`,
  signedChecksumsUrl: `${archiveBase}/sha256sums-signed-build.txt`,
  signedChecksumsSignatureUrl: `${archiveBase}/sha256sums-signed-build.txt.asc`,
  sha256: TOR_EXPERT_BUNDLE_SHA256,
  signingKeyFingerprint: TOR_BROWSER_DEVELOPERS_SIGNING_KEY,
  requiredFiles: Object.freeze([
    'tor/tor.exe',
    'data/geoip',
    'data/geoip6',
  ]),
});

function normalizedHex(value: unknown, bytes: number): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/\s+/g, '').toUpperCase();
  return new RegExp(`^[A-F0-9]{${bytes * 2}}$`).test(normalized) ? normalized : null;
}

function equalHex(left: unknown, right: string, bytes: number): boolean {
  const normalized = normalizedHex(left, bytes);
  if (!normalized) return false;
  return timingSafeEqual(Buffer.from(normalized, 'hex'), Buffer.from(right, 'hex'));
}

export function verifyTorExpertBundleDigest(value: unknown): boolean {
  return equalHex(value, TOR_EXPERT_BUNDLE_SHA256.toUpperCase(), 32);
}

export interface TorOpenPgpVerificationInput {
  artifactPath: string;
  signaturePath: string;
  keyringPath: string;
}

export interface TorOpenPgpVerificationResult {
  valid: boolean;
  primaryKeyFingerprint: string;
}

export async function verifyTorExpertBundleArtifact(input: TorOpenPgpVerificationInput & {
  sha256(filePath: string): Promise<string>;
  verifyOpenPgp(input: TorOpenPgpVerificationInput): Promise<TorOpenPgpVerificationResult>;
}): Promise<{ ok: true; sha256: string; signer: string }> {
  const digest = await input.sha256(input.artifactPath);
  if (!verifyTorExpertBundleDigest(digest)) throw new Error('tor_bundle_sha256_digest_mismatch');
  const signature = await input.verifyOpenPgp({
    artifactPath: input.artifactPath,
    signaturePath: input.signaturePath,
    keyringPath: input.keyringPath,
  });
  if (!signature.valid) throw new Error('tor_bundle_openpgp_signature_invalid');
  if (!equalHex(signature.primaryKeyFingerprint, TOR_BROWSER_DEVELOPERS_SIGNING_KEY, 20)) {
    throw new Error('tor_bundle_signer_fingerprint_mismatch');
  }
  return {
    ok: true,
    sha256: TOR_EXPERT_BUNDLE_SHA256,
    signer: TOR_BROWSER_DEVELOPERS_SIGNING_KEY,
  };
}

