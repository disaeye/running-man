import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { StoreValidationError } from "./types.js";

const KEY_BYTES = 32;
const IV_BYTES = 12;

export function decodeSecretsKey(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    throw new StoreValidationError("AGENT_SECRETS_KEY is required to encrypt or decrypt API keys");
  }
  const hexMatch = /^[0-9a-fA-F]{64}$/.test(trimmed);
  const buf = hexMatch ? Buffer.from(trimmed, "hex") : Buffer.from(trimmed, "base64");
  if (buf.length !== KEY_BYTES) {
    throw new StoreValidationError("AGENT_SECRETS_KEY must decode to 32 bytes");
  }
  return buf;
}

export function encryptSecret(plaintext: string, rawKey: string): string {
  const key = decodeSecretsKey(rawKey);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(encoded: string, rawKey: string): string {
  const key = decodeSecretsKey(rawKey);
  const parts = encoded.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new StoreValidationError("Unsupported encrypted secret envelope");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new StoreValidationError("Malformed encrypted secret envelope");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 4) {
    return "****";
  }
  return trimmed.slice(-4);
}

export function digestRequestPayload(value: unknown): string {
  const normalized = JSON.stringify(value ?? null);
  return createHash("sha256").update(normalized).digest("hex");
}

export function verifyHmacSha256Hex(rawBody: Buffer, secret: string, signature: string): boolean {
  if (!secret || !signature) {
    return false;
  }
  const cleanSig = signature.startsWith("sha256=") ? signature.slice(7) : signature;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  if (cleanSig.length !== expected.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ cleanSig.charCodeAt(i);
  }
  return diff === 0;
}
