import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const MANAGED_ROUTE_CREDENTIAL_SCHEMA_VERSION = 'managed_route_credentials_v1' as const;
export const MAX_MANAGED_ROUTE_CREDENTIAL_BYTES = 64 * 1024;

export type ManagedRouteNetworkType = 'residential' | 'mobile' | 'datacenter' | 'isp';

export interface ManagedRouteCredential {
  providerId: string;
  customerId: string;
  zone: string;
  password: string;
  apiToken: string;
  networkType: ManagedRouteNetworkType;
}

export interface ManagedRouteCredentialStatus {
  providerId: string;
  configured: boolean;
  credentialFingerprint: string;
  updatedAt: number;
}

export interface ManagedRouteCredentialEncryption {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

interface StoredCredentialDocument {
  schemaVersion: typeof MANAGED_ROUTE_CREDENTIAL_SCHEMA_VERSION;
  updatedAt: number;
  credentials: Record<string, ManagedRouteCredential>;
}

interface EncryptedCredentialEnvelope {
  schemaVersion: typeof MANAGED_ROUTE_CREDENTIAL_SCHEMA_VERSION;
  ciphertext: string;
}

function bounded(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string') throw new Error(`invalid_${name}`);
  const normalized = value.trim();
  if (!normalized || normalized.length > max || /[\u0000-\u001f\u007f]/.test(normalized)) throw new Error(`invalid_${name}`);
  return normalized;
}

function validateCredential(input: ManagedRouteCredential): ManagedRouteCredential {
  const networkType = input?.networkType;
  if (!['residential', 'mobile', 'datacenter', 'isp'].includes(networkType)) throw new Error('invalid_network_type');
  return {
    providerId: bounded(input.providerId, 'provider_id', 64),
    customerId: bounded(input.customerId, 'customer_id', 256),
    zone: bounded(input.zone, 'zone', 256),
    password: bounded(input.password, 'password', 4096),
    apiToken: bounded(input.apiToken, 'api_token', 4096),
    networkType,
  };
}

function fingerprint(credential: ManagedRouteCredential): string {
  return createHash('sha256')
    .update(`${credential.providerId}\0${credential.customerId}\0${credential.zone}\0${credential.networkType}`)
    .digest('hex')
    .slice(0, 16);
}

export function createManagedRouteCredentialVault(options: {
  filePath: string;
  encryption: ManagedRouteCredentialEncryption;
  now?: () => number;
}) {
  const filePath = path.resolve(options.filePath);
  const now = options.now ?? Date.now;
  let mutation: Promise<unknown> = Promise.resolve();

  const emptyDocument = (): StoredCredentialDocument => ({
    schemaVersion: MANAGED_ROUTE_CREDENTIAL_SCHEMA_VERSION,
    updatedAt: now(),
    credentials: {},
  });

  const requireEncryption = () => {
    if (!options.encryption.isEncryptionAvailable()) throw new Error('credential_encryption_unavailable');
  };

  const readDocument = (): StoredCredentialDocument => {
    requireEncryption();
    if (!existsSync(filePath)) return emptyDocument();
    const stat = statSync(filePath);
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_MANAGED_ROUTE_CREDENTIAL_BYTES) throw new Error('credential_store_invalid_size');
    try {
      const envelope = JSON.parse(readFileSync(filePath, 'utf8')) as EncryptedCredentialEnvelope;
      if (envelope.schemaVersion !== MANAGED_ROUTE_CREDENTIAL_SCHEMA_VERSION || typeof envelope.ciphertext !== 'string') {
        throw new Error('credential_store_schema_mismatch');
      }
      const plaintext = options.encryption.decryptString(Buffer.from(envelope.ciphertext, 'base64'));
      if (Buffer.byteLength(plaintext) > MAX_MANAGED_ROUTE_CREDENTIAL_BYTES) throw new Error('credential_store_invalid_size');
      const document = JSON.parse(plaintext) as StoredCredentialDocument;
      if (document.schemaVersion !== MANAGED_ROUTE_CREDENTIAL_SCHEMA_VERSION || !document.credentials || typeof document.credentials !== 'object') {
        throw new Error('credential_store_schema_mismatch');
      }
      const credentials: Record<string, ManagedRouteCredential> = {};
      for (const [providerId, credential] of Object.entries(document.credentials)) {
        const validated = validateCredential(credential);
        if (providerId !== validated.providerId) throw new Error('credential_store_provider_mismatch');
        credentials[providerId] = validated;
      }
      return { schemaVersion: MANAGED_ROUTE_CREDENTIAL_SCHEMA_VERSION, updatedAt: document.updatedAt, credentials };
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('credential_')) throw error;
      throw new Error('credential_store_corrupt');
    }
  };

  const writeDocument = (document: StoredCredentialDocument): void => {
    requireEncryption();
    const plaintext = JSON.stringify(document);
    if (Buffer.byteLength(plaintext) > MAX_MANAGED_ROUTE_CREDENTIAL_BYTES) throw new Error('credential_store_limit_exceeded');
    const ciphertext = options.encryption.encryptString(plaintext);
    const envelope = JSON.stringify({
      schemaVersion: MANAGED_ROUTE_CREDENTIAL_SCHEMA_VERSION,
      ciphertext: ciphertext.toString('base64'),
    } satisfies EncryptedCredentialEnvelope);
    if (Buffer.byteLength(envelope) > MAX_MANAGED_ROUTE_CREDENTIAL_BYTES) throw new Error('credential_store_limit_exceeded');
    const parent = path.dirname(filePath);
    mkdirSync(parent, { recursive: true });
    const temporary = path.join(parent, `${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
    writeFileSync(temporary, envelope, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    chmodSync(temporary, 0o600);
    renameSync(temporary, filePath);
    chmodSync(filePath, 0o600);
  };

  const serializeMutation = <T>(operation: () => T | Promise<T>): Promise<T> => {
    const next = mutation.then(operation, operation);
    mutation = next.then(() => undefined, () => undefined);
    return next;
  };

  return {
    async load(providerId: string): Promise<ManagedRouteCredential | null> {
      const id = bounded(providerId, 'provider_id', 64);
      const value = readDocument().credentials[id];
      return value ? { ...value } : null;
    },

    save(input: ManagedRouteCredential): Promise<ManagedRouteCredentialStatus> {
      return serializeMutation(() => {
        const credential = validateCredential(input);
        const document = readDocument();
        const updatedAt = now();
        document.updatedAt = updatedAt;
        document.credentials[credential.providerId] = credential;
        writeDocument(document);
        return {
          providerId: credential.providerId,
          configured: true,
          credentialFingerprint: fingerprint(credential),
          updatedAt,
        };
      });
    },

    remove(providerId: string): Promise<void> {
      return serializeMutation(() => {
        const id = bounded(providerId, 'provider_id', 64);
        const document = readDocument();
        delete document.credentials[id];
        document.updatedAt = now();
        writeDocument(document);
      });
    },

    status(providerId: string): ManagedRouteCredentialStatus {
      const id = bounded(providerId, 'provider_id', 64);
      const credential = readDocument().credentials[id];
      return {
        providerId: id,
        configured: Boolean(credential),
        credentialFingerprint: credential ? fingerprint(credential) : '',
        updatedAt: readDocument().updatedAt,
      };
    },
  };
}
