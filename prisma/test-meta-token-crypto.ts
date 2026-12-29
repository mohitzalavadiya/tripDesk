import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  decryptMetaToken,
  encryptMetaToken,
  getMetaTokenKeyRingFromEnv,
  needsTokenReencryption,
  parseEncryptionKey,
  type TokenKeyRing,
} from "../src/lib/security/token-crypto";

function run() {
  const rawKeyV1 = randomBytes(32);
  const rawKeyV2 = randomBytes(32);

  const ringV1: TokenKeyRing = { currentVersion: 1, keys: { 1: rawKeyV1 } };
  const ringV2WithHistory: TokenKeyRing = {
    currentVersion: 2,
    keys: { 1: rawKeyV1, 2: rawKeyV2 },
  };

  // 1. Round-trip encryption / decryption
  const sample = "SYNTHETIC_TEST_TOKEN_NOT_REAL_1234567890";
  const enc1 = encryptMetaToken(sample, { aad: "agency_a:page_1", keyRing: ringV1 });
  const enc2 = encryptMetaToken(sample, { aad: "agency_a:page_1", keyRing: ringV1 });

  assert.match(enc1, /^v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
  assert.notEqual(enc1, enc2, "Random IV must produce distinct ciphertexts");
  assert.equal(decryptMetaToken(enc1, { aad: "agency_a:page_1", keyRing: ringV1 }), sample);
  assert.equal(decryptMetaToken(enc2, { aad: "agency_a:page_1", keyRing: ringV1 }), sample);

  // 2. AAD mismatch (cross-tenant swap protection)
  assert.throws(
    () => decryptMetaToken(enc1, { aad: "agency_b:page_1", keyRing: ringV1 }),
    /authentication check failed/
  );

  // 3. Tampered ciphertext & authTag detection (flip byte 0 deterministically)
  const [ver, iv, tag, ct] = enc1.split(":");
  const ctBuf = Buffer.from(ct, "base64url");
  ctBuf[0] ^= 0xff;
  const tamperedCt = ctBuf.toString("base64url");
  const tagBuf = Buffer.from(tag, "base64url");
  tagBuf[0] ^= 0xff;
  const tamperedTag = tagBuf.toString("base64url");
  assert.throws(
    () => decryptMetaToken(`${ver}:${iv}:${tag}:${tamperedCt}`, { aad: "agency_a:page_1", keyRing: ringV1 }),
    /authentication check failed/
  );
  assert.throws(
    () => decryptMetaToken(`${ver}:${iv}:${tamperedTag}:${ct}`, { aad: "agency_a:page_1", keyRing: ringV1 }),
    /authentication check failed/
  );

  // 4. Key-version rotation support
  assert.equal(needsTokenReencryption(enc1, ringV1), false);
  assert.equal(needsTokenReencryption(enc1, ringV2WithHistory), true);
  assert.equal(decryptMetaToken(enc1, { aad: "agency_a:page_1", keyRing: ringV2WithHistory }), sample);

  const reencrypted = encryptMetaToken(sample, { aad: "agency_a:page_1", keyRing: ringV2WithHistory });
  assert.match(reencrypted, /^v2:/);
  assert.equal(needsTokenReencryption(reencrypted, ringV2WithHistory), false);
  assert.equal(decryptMetaToken(reencrypted, { aad: "agency_a:page_1", keyRing: ringV2WithHistory }), sample);

  // Missing historical key must fail cleanly
  const ringV2Only: TokenKeyRing = { currentVersion: 2, keys: { 2: rawKeyV2 } };
  assert.throws(
    () => decryptMetaToken(enc1, { aad: "agency_a:page_1", keyRing: ringV2Only }),
    /No decryption key configured for token key version v1/
  );

  // 5. Key parsing validation (hex + base64 + invalid cases)
  assert.equal(parseEncryptionKey(rawKeyV1.toString("hex")).length, 32);
  assert.equal(parseEncryptionKey(rawKeyV1.toString("base64")).length, 32);
  assert.throws(() => parseEncryptionKey(undefined), /required/);
  assert.throws(() => parseEncryptionKey(""), /required/);
  assert.throws(() => parseEncryptionKey("short"), /32 bytes/);
  assert.throws(() => parseEncryptionKey("not valid!@#"), /invalid encoding/);

  // 6. Env key ring helper
  const envRing = getMetaTokenKeyRingFromEnv({
    META_TOKEN_ENCRYPTION_KEY: rawKeyV2.toString("hex"),
    META_TOKEN_ENCRYPTION_KEY_VERSION: "2",
    META_TOKEN_ENCRYPTION_KEY_V1: rawKeyV1.toString("base64"),
  });
  assert.equal(envRing.currentVersion, 2);
  assert.equal(decryptMetaToken(enc1, { aad: "agency_a:page_1", keyRing: envRing }), sample);

  // 7. Malformed envelope & empty plaintext
  assert.throws(() => encryptMetaToken("", { keyRing: ringV1 }), /empty/);
  assert.throws(() => decryptMetaToken("plaintext-token", { keyRing: ringV1 }), /format is invalid/);

  console.log("META_TOKEN_CRYPTO_TESTS: PASS (7/7 groups)");
}

run();
