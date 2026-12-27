import type { BackupEnvelopeV2 } from '../shared/types';
import { SCHEMA_VERSION } from '../shared/constants';

const PBKDF2_ITERATIONS = 250_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBackupPayload(
  payload: NonNullable<BackupEnvelopeV2['payload']>,
  password: string,
  appVersion: string
): Promise<BackupEnvelopeV2> {
  if (!password || password.length < 6) {
    throw new Error('Passphrase must be at least 6 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS);

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );

  return {
    format: 'meroshare-analytics-backup',
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    encrypted: true,
    crypto: {
      alg: 'AES-GCM',
      kdf: 'PBKDF2',
      hash: 'SHA-256',
      iterations: PBKDF2_ITERATIONS,
      saltB64: bytesToBase64(salt),
      ivB64: bytesToBase64(iv),
      ciphertextB64: bytesToBase64(new Uint8Array(encrypted)),
    },
  };
}

export async function decryptBackupEnvelope(
  envelope: BackupEnvelopeV2,
  password: string
): Promise<NonNullable<BackupEnvelopeV2['payload']>> {
  if (!envelope.encrypted || !envelope.crypto) {
    if (!envelope.payload) throw new Error('Backup contains no payload.');
    return envelope.payload;
  }
  if (!password) {
    throw new Error('Passphrase is required to decrypt this backup.');
  }

  const salt = base64ToBytes(envelope.crypto.saltB64);
  const iv = base64ToBytes(envelope.crypto.ivB64);
  const ciphertext = base64ToBytes(envelope.crypto.ciphertextB64);
  const iterations = envelope.crypto.iterations || PBKDF2_ITERATIONS;

  const key = await deriveAesKey(password, salt, iterations);
  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const jsonStr = new TextDecoder().decode(decrypted);
    return JSON.parse(jsonStr) as NonNullable<BackupEnvelopeV2['payload']>;
  } catch {
    throw new Error('Incorrect passphrase or corrupted encrypted backup.');
  }
}

export function createPlainBackupEnvelope(
  payload: NonNullable<BackupEnvelopeV2['payload']>,
  appVersion: string
): BackupEnvelopeV2 {
  return {
    format: 'meroshare-analytics-backup',
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    encrypted: false,
    payload,
  };
}
