// Server-only encryption helpers. Never import from route or component files.
// Uses AES-256-GCM with a key from BANK_DETAILS_ENCRYPTION_KEY env var.
// If the key is not set, bank details are stored as plaintext (dev fallback).

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96-bit IV for GCM
const TAG_LENGTH = 16; // 128-bit auth tag

function getKey(): Buffer | null {
  const keyHex = process.env["BANK_DETAILS_ENCRYPTION_KEY"];
  if (!keyHex) return null;
  // Accept a 64-char hex string (32 bytes) or a 32-char passphrase.
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    return Buffer.from(keyHex, "hex");
  }
  // Derive a 32-byte key from a passphrase using SHA-256.
  const crypto = require("node:crypto");
  return crypto.createHash("sha256").update(keyHex).digest();
}

export function encryptText(plaintext: string): string {
  const key = getKey();
  if (!key) return plaintext; // dev fallback: no encryption
  const crypto = require("node:crypto");
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Format: base64(iv + tag + ciphertext)
  const combined = Buffer.concat([iv, tag, encrypted]);
  return `enc:${combined.toString("base64")}`;
}

export function decryptText(ciphertext: string): string {
  if (!ciphertext.startsWith("enc:")) return ciphertext; // plaintext passthrough
  const key = getKey();
  if (!key) return ciphertext; // can't decrypt without key
  const crypto = require("node:crypto");
  const combined = Buffer.from(ciphertext.slice(4), "base64");
  const iv = combined.subarray(0, IV_LENGTH);
  const tag = combined.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = combined.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith("enc:");
}