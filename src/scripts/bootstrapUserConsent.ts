import { readFile } from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";
import { createHash } from "node:crypto";

async function main() {
  const environment = process.argv.find((value) => value.startsWith("--environment="))?.split("=")[1] ?? "local";
  const uploadOnly = process.argv.includes("--upload-only");
  if (!["local", "development", "stg"].includes(environment)) throw new Error("Use local, development, or stg");
  if (environment !== "local" && !uploadOnly) throw new Error("Non-local bootstrap requires --upload-only; remote databases are never modified by this script");
  process.env.NODE_ENV = environment;
  dotenv.config({ path: path.resolve(process.cwd(), `.env.${environment}`), override: true, quiet: true });
  const expectedBucket = environment === "stg" ? "waterdrop-storage-stg" : "waterdrop-storage-dev";
  if (process.env.R2_BUCKET !== expectedBucket) throw new Error(`Expected bucket ${expectedBucket}`);
  const { consentStorage, consentNamespace, hashConsent, validateConsentHtml } = await import("../lib/consentStorage");
  const namespace = consentNamespace();
  const source = environment === "stg" ? "src/assets/html/user-consent.html" : "src/assets/html/local-development/user-consent.html";
  const bytes = validateConsentHtml(await readFile(source));
  const documentSha256 = hashConsent(bytes);
  // Stable version identity makes this import safely repeatable in a second environment DB.
  const identity = createHash("sha256").update(`${namespace}:${documentSha256}`).digest("hex");
  const versionId = `${identity.slice(0, 8)}-${identity.slice(8, 12)}-5${identity.slice(13, 16)}-a${identity.slice(17, 20)}-${identity.slice(20, 32)}`;
  const objectKey = `consent/${namespace}/published/${versionId}/${documentSha256}.html`;
  const documentUrl = await consentStorage.put(objectKey, bytes, "text/html; charset=utf-8");
  if (hashConsent(await consentStorage.get(objectKey)) !== documentSha256) throw new Error("R2 verification failed");
  const metadata = { environment, bucket: expectedBucket, source, versionId, version: `2026-12-02.${documentSha256.slice(0, 12)}`, objectKey, documentUrl, documentSha256, byteSize: bytes.length };
  if (!uploadOnly) {
    const repository = await import("../repository/userConsent");
    const { client } = await import("../lib/initDB");
    try {
      const current = await repository.getConsentPolicy();
      if (current.currentVersion && current.currentVersion.id !== versionId) throw new Error("A different version is already current; use admin publishing instead of bootstrap");
      let version;
      try { version = await repository.getConsentVersion(versionId); }
      catch (error: any) { if (error.statusCode !== 404) throw error; }
      if (!version) await repository.createConsentVersion({ id: versionId, policyKey: repository.CONSENT_POLICY_KEY, version: metadata.version,
        title: "水滴平台服務條款與會員積點回饋協議", objectKey, documentUrl, documentSha256, byteSize: bytes.length });
      await repository.publishConsentVersion({ versionId, expectedPolicyRevision: current.policyRevision, actorId: null, objectKey, documentUrl });
      const policy = await repository.getConsentPolicy();
      console.log(JSON.stringify({ ...metadata, registeredLocally: true, enforcementEnabled: policy.enforcementEnabled, policyRevision: policy.policyRevision }, null, 2));
    } finally { await client.end(); }
  } else console.log(JSON.stringify({ ...metadata, registeredLocally: false, databaseAccess: "none" }, null, 2));
}
main().catch(() => { console.error("Consent bootstrap failed; no credentials are printed. Check storage/configuration and retry."); process.exitCode = 1; });
