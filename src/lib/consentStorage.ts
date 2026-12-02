import "./env";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { CustomError } from "./error";

export const MAX_CONSENT_BYTES = 2 * 1024 * 1024;
export function consentNamespace() {
  const env = process.env.NODE_ENV ?? "local";
  if (env === "local" || env === "development") return "local-development";
  if (env === "stg" || env === "production" || env === "test") return env;
  throw new CustomError("Unsupported consent environment", 503, "CONSENT_UNAVAILABLE");
}
function config() {
  const { R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL } = process.env;
  if (!R2_ACCOUNT_ID || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_PUBLIC_URL) throw new CustomError("Consent storage is not configured", 503, "CONSENT_UNAVAILABLE");
  if (!R2_PUBLIC_URL.startsWith("https://")) throw new CustomError("Consent storage requires HTTPS", 503, "CONSENT_UNAVAILABLE");
  return { bucket: R2_BUCKET, publicUrl: R2_PUBLIC_URL.replace(/\/$/, ""), client: new S3Client({ region: "auto", endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY }, forcePathStyle: true }) };
}
export function hashConsent(bytes: Buffer) { return createHash("sha256").update(bytes).digest("hex"); }
export function validateConsentHtml(bytes: Buffer) {
  if (!bytes.length || bytes.length > MAX_CONSENT_BYTES) throw new CustomError("HTML must be between 1 byte and 2 MiB", bytes.length ? 413 : 400);
  let html: string;
  try { html = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new CustomError("Consent document must be UTF-8", 400); }
  if (!/<html(?:\s|>)/i.test(html) || !/<body(?:\s|>)/i.test(html) || !/<\/html\s*>/i.test(html) || html.includes("\0")) throw new CustomError("A complete HTML document is required", 400);
  // Reading detection is injected by Flutter; uploaded documents contain text and CSS only.
  // Reject embedded scripts, inline event handlers, active embeds and remote resources.
  if (/<(?:script|iframe|object|embed|form|base)\b/i.test(html) || /\s+on[a-z]+\s*=/i.test(html) || /javascript\s*:/i.test(html) || /<(?:script|img|link|video|audio|source)\b[^>]*\b(?:src|href)\s*=/i.test(html) || /http-equiv\s*=\s*["']?refresh/i.test(html)) {
    throw new CustomError("Consent HTML must contain text and CSS only, without scripts, embeds or external resources", 400);
  }
  return bytes;
}

export function encryptConsentDraft(bytes: Buffer) {
  const key = randomBytes(32), nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return { encryptionKey: key.toString("hex"), bytes: Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]) };
}
export function decryptConsentDraft(bytes: Buffer, key: string) {
  try {
    const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
  } catch { throw new CustomError("Consent document integrity check failed", 503, "CONSENT_UNAVAILABLE"); }
}

// Exposed as an object for dependency substitution in disposable integration tests.
export const consentStorage = {
  async put(key: string, bytes: Buffer, contentType: string) {
    const { client, bucket, publicUrl } = config();
    try {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable", IfNoneMatch: "*" }));
    } catch (error: any) {
      if (error.$metadata?.httpStatusCode === 412) {
        // A lost successful response may be retried, but different bytes never overwrite.
        const existing = await this.get(key);
        if (!existing.equals(bytes)) throw new CustomError("Consent object already exists", 409, "CONSENT_OBJECT_CONFLICT");
      } else throw error;
    } finally { client.destroy(); }
    return `${publicUrl}/${key}`;
  },
  async get(key: string) {
    const { client, bucket } = config();
    try {
      const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!object.Body || (object.ContentLength ?? 0) > MAX_CONSENT_BYTES + 28) throw new CustomError("Consent object is unavailable", 503, "CONSENT_UNAVAILABLE");
      const bytes = Buffer.from(await object.Body.transformToByteArray());
      if (bytes.length > MAX_CONSENT_BYTES + 28) throw new CustomError("Consent object is too large", 503, "CONSENT_UNAVAILABLE");
      return bytes;
    } finally { client.destroy(); }
  },
};
