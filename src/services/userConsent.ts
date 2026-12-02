import { randomUUID } from "node:crypto";
import * as repository from "../repository/userConsent";
import { consentNamespace, consentStorage, decryptConsentDraft, encryptConsentDraft, hashConsent, validateConsentHtml } from "../lib/consentStorage";
import { CustomError, handleServiceError } from "../lib/error";

async function respond<T>(operation: () => Promise<T>) {
  try { return { success: true as const, data: await operation() }; }
  catch (error) { return handleServiceError(error); }
}

export async function uploadConsentVersion(bytes: Buffer, version: string, title: string, actorId: string | null) {
  validateConsentHtml(bytes);
  const id = randomUUID(), documentSha256 = hashConsent(bytes);
  const draft = encryptConsentDraft(bytes);
  const objectKey = `consent/${consentNamespace()}/drafts/${id}/${documentSha256}.bin`;
  // Cloud storage and DB cannot share a transaction. A failed insert leaves only encrypted
  // orphan bytes, never a live policy or publicly readable draft.
  await consentStorage.put(objectKey, draft.bytes, "application/octet-stream");
  return repository.createConsentVersion({ id, policyKey: repository.CONSENT_POLICY_KEY, version, title, objectKey,
    draftEncryptionKey: draft.encryptionKey, documentSha256, byteSize: bytes.length, createdByAccountId: actorId });
}

export async function readConsentHtml(versionId: string) {
  const version = await repository.getConsentVersion(versionId);
  const stored = await consentStorage.get(version.objectKey);
  const html = version.draftEncryptionKey ? decryptConsentDraft(stored, version.draftEncryptionKey) : stored;
  if (hashConsent(html) !== version.documentSha256 || html.length !== version.byteSize) throw new CustomError("Consent document integrity check failed", 503, "CONSENT_UNAVAILABLE");
  return html;
}

export async function publishConsent(versionId: string, expectedPolicyRevision: number, actorId: string | null) {
  const version = await repository.getConsentVersion(versionId);
  const policy = await repository.getConsentPolicy();
  if (policy.currentVersion?.id === versionId) return policy;
  if (policy.policyRevision !== expectedPolicyRevision) throw new CustomError("Consent policy changed", 409, "CONSENT_POLICY_CHANGED");
  if (version.publishedAt) throw new CustomError("Published versions cannot be reactivated", 409, "CONSENT_VERSION_PUBLISHED");
  const html = await readConsentHtml(versionId);
  const objectKey = `consent/${consentNamespace()}/published/${version.id}/${version.documentSha256}.html`;
  const documentUrl = await consentStorage.put(objectKey, html, version.contentType);
  // Verify stored bytes before the DB pointer can become visible.
  if (hashConsent(await consentStorage.get(objectKey)) !== version.documentSha256) throw new CustomError("Consent upload verification failed", 503, "CONSENT_UNAVAILABLE");
  await repository.publishConsentVersion({ versionId, expectedPolicyRevision, actorId, objectKey, documentUrl });
  return repository.getConsentPolicy();
}

export default {
  current: () => respond(repository.getConsentPolicy),
  status: (userId: string) => respond(() => repository.getConsentStatus(userId)),
  accept: (userId: string, input: { versionId: string; documentSha256: string }) => respond(() => repository.acceptConsent(userId, input.versionId, input.documentSha256)),
  list: (page: number, limit: number, status?: "draft" | "published") => respond(() => repository.listConsentVersions(page, limit, status)),
  detail: (id: string) => respond(async () => repository.publicConsentVersion(await repository.getConsentVersion(id))),
  upload: (bytes: Buffer, version: string, title: string, actorId: string) => respond(async () => repository.publicConsentVersion(await uploadConsentVersion(bytes, version, title, actorId))),
  publish: (id: string, revision: number, actorId: string) => respond(() => publishConsent(id, revision, actorId)),
  enforcement: (enabled: boolean, revision: number, actorId: string) => respond(() => repository.setConsentEnforcement(enabled, revision, actorId)),
  preview: (id: string) => respond(() => readConsentHtml(id)),
};
