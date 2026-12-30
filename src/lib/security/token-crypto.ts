import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import "server-only";

/**
 * Envelope format:
 *   v{keyVersion}:{ivBase64Url}:{authTagBase64Url}:{ciphertextBase64Url}
 *
 * Uses AES-256-GCM authenticated encryption with a 12-byte random IV and 16-byte auth tag.
 * Supports optional Additional Authenticated Data (AAD) to cryptographically bind ciphertext
 * to a tenant context (e.g. `agencyId` or `agencyId:pageId`).
 */

const ALGORITHM = "aes-256-gcm";
const REQUIRED_KEY_BYTES = 32;
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const ENVELOPE_PATTERN = /^v([1-9]\d*):([A-Za-z0-9_-]+):([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)$/;

export interface TokenKeyRing {
  currentVersion: number;
  keys: Record<number, Buffer>;
}

/**
 * Strictly parses a 32-byte encryption key from 64-char hex or standard/url-safe base64.
 * Fails closed with a generic error that never echoes the key material.
 */
export function parseEncryptionKey(rawKey: string | undefined, label = "META_TOKEN_ENCRYPTION_KEY"): Buffer {
  if (!rawKey || typeof rawKey !== "string") {
    throw new Error(`${label} is required and must be a 32-byte key (64 hex chars or base64).`);
  }

  const trimmed = rawKey.trim();
  if (!trimmed) {
    throw new Error(`${label} cannot be empty.`);
  }

  let keyBuffer: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    keyBuffer = Buffer.from(trimmed, "hex");
  } else {
    // Reject obvious non-base64 characters before decoding
    if (!/^[A-Za-z0-9+/_-]+=*$/.test(trimmed)) {
      throw new Error(`${label} has invalid encoding. Expected 64-char hex or base64 for 32 bytes.`);
    }
    const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
    keyBuffer = Buffer.from(normalized, "base64");
  }

  if (keyBuffer.length !== REQUIRED_KEY_BYTES) {
    throw new Error(
      `${label} must decode to exactly ${REQUIRED_KEY_BYTES} bytes (got ${keyBuffer.length}).`
    );
  }

  return keyBuffer;
}

/**
 * Resolves the active key ring from environment variables:
 * - Primary key: `META_TOKEN_ENCRYPTION_KEY` (version defaults to `META_TOKEN_ENCRYPTION_KEY_VERSION` or `1`)
 * - Optional historical/rotation keys: `META_TOKEN_ENCRYPTION_KEY_V1`, `META_TOKEN_ENCRYPTION_KEY_V2`, ...
 */
export function getMetaTokenKeyRingFromEnv(env: NodeJS.ProcessEnv = process.env): TokenKeyRing {
  const versionRaw = env.META_TOKEN_ENCRYPTION_KEY_VERSION?.trim();
  const currentVersion = versionRaw ? Number(versionRaw) : 1;

  if (!Number.isInteger(currentVersion) || currentVersion < 1) {
    throw new Error("META_TOKEN_ENCRYPTION_KEY_VERSION must be a positive integer.");
  }

  const primaryKey = parseEncryptionKey(env.META_TOKEN_ENCRYPTION_KEY, "META_TOKEN_ENCRYPTION_KEY");
  const keys: Record<number, Buffer> = {
    [currentVersion]: primaryKey,
  };

  for (const [envName, envValue] of Object.entries(env)) {
    const match = /^META_TOKEN_ENCRYPTION_KEY_V([1-9]\d*)$/.exec(envName);
    if (!match || !envValue) continue;
    const ver = Number(match[1]);
    if (ver === currentVersion) continue;
    keys[ver] = parseEncryptionKey(envValue, envName);
  }

  return { currentVersion, keys };
}

/**
 * Validates that META_TOKEN_ENCRYPTION_KEY is present and well-formed.
 * Safe to call at startup or before starting an OAuth flow.
 */
export function assertMetaTokenEncryptionConfigured(env: NodeJS.ProcessEnv = process.env): void {
  getMetaTokenKeyRingFromEnv(env);
}

/**
 * Encrypts a plaintext Meta token using AES-256-GCM.
 * Returns a versioned envelope string safe to store in the database.
 */
export function encryptMetaToken(
  plaintext: string,
  options?: {
    aad?: string;
    keyRing?: TokenKeyRing;
  }
): string {
  if (!plaintext || typeof plaintext !== "string") {
    throw new Error("Cannot encrypt empty token value.");
  }

  const ring = options?.keyRing ?? getMetaTokenKeyRingFromEnv();
  const key = ring.keys[ring.currentVersion];
  if (!key || key.length !== REQUIRED_KEY_BYTES) {
    throw new Error(`Encryption key for version v${ring.currentVersion} is missing or invalid.`);
  }

  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  if (options?.aad) {
    cipher.setAAD(Buffer.from(options.aad, "utf8"));
  }

  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `v${ring.currentVersion}:${iv.toString("base64url")}:${authTag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

/**
 * Decrypts a versioned AES-256-GCM token envelope.
 * Throws on invalid format, unknown key version, tampered payload, or mismatched AAD.
 * Never includes the plaintext token or ciphertext in error messages.
 */
export function decryptMetaToken(
  envelope: string,
  options?: {
    aad?: string;
    keyRing?: TokenKeyRing;
  }
): string {
  if (!envelope || typeof envelope !== "string") {
    throw new Error("Encrypted token value is missing or invalid.");
  }

  const match = ENVELOPE_PATTERN.exec(envelope.trim());
  if (!match) {
    throw new Error("Encrypted token envelope format is invalid.");
  }

  const version = Number(match[1]);
  const iv = Buffer.from(match[2], "base64url");
  const authTag = Buffer.from(match[3], "base64url");
  const ciphertext = Buffer.from(match[4], "base64url");

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES || ciphertext.length === 0) {
    throw new Error("Encrypted token envelope has invalid component lengths.");
  }

  const ring = options?.keyRing ?? getMetaTokenKeyRingFromEnv();
  const key = ring.keys[version];
  if (!key || key.length !== REQUIRED_KEY_BYTES) {
    throw new Error(`No decryption key configured for token key version v${version}.`);
  }

  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });

    if (options?.aad) {
      decipher.setAAD(Buffer.from(options.aad, "utf8"));
    }

    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    throw new Error("Failed to decrypt token: authentication check failed.");
  }
}

/**
 * Returns true if the stored envelope was encrypted with an older key version
 * than the active current version (indicating re-encryption is recommended).
 */
export function needsTokenReencryption(
  envelope: string,
  keyRing?: TokenKeyRing
): boolean {
  const match = ENVELOPE_PATTERN.exec(envelope.trim());
  if (!match) return false;
  const version = Number(match[1]);
  const ring = keyRing ?? getMetaTokenKeyRingFromEnv();
  return version !== ring.currentVersion;
}
