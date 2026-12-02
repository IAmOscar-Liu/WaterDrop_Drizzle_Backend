import { and, count, desc, eq, isNotNull, isNull } from "drizzle-orm";
import db from "../lib/initDB";
import * as schema from "../db/schema";
import { CustomError } from "../lib/error";

export const CONSENT_POLICY_KEY = "user-consent";
export type PublicConsentVersion = ReturnType<typeof publicConsentVersion>;

export function publicConsentVersion(version: schema.ConsentVersion) {
  const { draftEncryptionKey: _, objectKey: __, ...metadata } = version;
  return metadata;
}

export async function getConsentVersion(id: string) {
  const version = await db.query.consentVersionTable.findFirst({ where: and(eq(schema.consentVersionTable.id, id), eq(schema.consentVersionTable.policyKey, CONSENT_POLICY_KEY)) });
  if (!version) throw new CustomError("Consent version not found", 404);
  return version;
}

export async function getConsentPolicy() {
  const policy = await db.query.consentPolicyTable.findFirst({ where: eq(schema.consentPolicyTable.key, CONSENT_POLICY_KEY) });
  const version = policy?.currentVersionId ? await getConsentVersion(policy.currentVersionId) : null;
  if (policy?.enforcementEnabled && (!version?.publishedAt || !version.documentUrl)) {
    throw new CustomError("Consent is unavailable", 503, "CONSENT_UNAVAILABLE");
  }
  return { policyRevision: policy?.revision ?? 0, enforcementEnabled: policy?.enforcementEnabled ?? false,
    currentVersion: version ? publicConsentVersion(version) : null };
}

export async function assertAppUser(userId: string) {
  const user = await db.query.userTable.findFirst({ where: eq(schema.userTable.id, userId), columns: { id: true } });
  if (!user) throw new CustomError("App user required", 403, "APP_USER_REQUIRED");
}

export async function getConsentStatus(userId: string) {
  await assertAppUser(userId);
  // A shared policy lock keeps metadata and acceptance evaluation on the same publication.
  return db.transaction(async (tx) => {
    const [policy] = await tx.select().from(schema.consentPolicyTable).where(eq(schema.consentPolicyTable.key, CONSENT_POLICY_KEY)).for("share");
    const version = policy?.currentVersionId ? await tx.query.consentVersionTable.findFirst({ where: eq(schema.consentVersionTable.id, policy.currentVersionId) }) : null;
    if (policy?.enforcementEnabled && (!version?.publishedAt || !version.documentUrl)) throw new CustomError("Consent is unavailable", 503, "CONSENT_UNAVAILABLE");
    const latest = await tx.query.userConsentAcceptanceTable.findFirst({ where: eq(schema.userConsentAcceptanceTable.userId, userId), orderBy: [desc(schema.userConsentAcceptanceTable.acceptedAt)] });
    const currentAcceptance = version ? await tx.query.userConsentAcceptanceTable.findFirst({ where: and(eq(schema.userConsentAcceptanceTable.userId, userId), eq(schema.userConsentAcceptanceTable.versionId, version.id)) }) : null;
    return { policyRevision: policy?.revision ?? 0, enforcementEnabled: policy?.enforcementEnabled ?? false,
      requiresConsent: !!policy?.enforcementEnabled && !currentAcceptance,
      currentVersion: version ? publicConsentVersion(version) : null,
      acceptedVersionId: latest?.versionId ?? null, acceptedAt: latest?.acceptedAt ?? null };
  });
}

export async function assertCurrentConsent(userId: string) {
  // With enforcement disabled, preserve each endpoint's existing identity/error contract.
  // Explicit status/accept calls still require a real App user.
  const policy = await db.query.consentPolicyTable.findFirst({ where: eq(schema.consentPolicyTable.key, CONSENT_POLICY_KEY) });
  if (!policy?.enforcementEnabled) return;
  const status = await getConsentStatus(userId);
  if (status.requiresConsent) throw new CustomError("Please accept the current user agreement", 403, "CONSENT_REQUIRED");
}

export async function createConsentVersion(input: schema.NewConsentVersion) {
  try {
    return await db.transaction(async (tx) => {
      await tx.insert(schema.consentPolicyTable).values({ key: CONSENT_POLICY_KEY }).onConflictDoNothing();
      const [version] = await tx.insert(schema.consentVersionTable).values({ ...input, policyKey: CONSENT_POLICY_KEY }).returning();
      return version;
    });
  } catch (error: any) {
    if ((error.cause?.code ?? error.code) === "23505") throw new CustomError("Consent version already exists", 409, "CONSENT_VERSION_EXISTS");
    throw error;
  }
}

export async function listConsentVersions(page = 1, limit = 20, status?: "draft" | "published") {
  const conditions = [eq(schema.consentVersionTable.policyKey, CONSENT_POLICY_KEY)];
  if (status) conditions.push(status === "draft" ? isNull(schema.consentVersionTable.publishedAt) : isNotNull(schema.consentVersionTable.publishedAt));
  const where = and(...conditions);
  const [total] = await db.select({ value: count() }).from(schema.consentVersionTable).where(where);
  const versions = await db.select().from(schema.consentVersionTable).where(where).orderBy(desc(schema.consentVersionTable.createdAt)).limit(limit).offset((page - 1) * limit);
  return { versions: versions.map(publicConsentVersion), page, limit, total: total.value, totalPages: Math.ceil(total.value / limit) };
}

export async function publishConsentVersion(input: { versionId: string; expectedPolicyRevision: number; actorId: string | null; objectKey: string; documentUrl: string }) {
  return db.transaction(async (tx) => {
    const [policy] = await tx.select().from(schema.consentPolicyTable).where(eq(schema.consentPolicyTable.key, CONSENT_POLICY_KEY)).for("update");
    if (!policy) throw new CustomError("Consent policy not initialized", 409);
    // Same-version retries succeed even if a previous successful request advanced the revision.
    if (policy.currentVersionId === input.versionId) return;
    if (policy.revision !== input.expectedPolicyRevision) throw new CustomError("Consent policy changed; refresh before publishing", 409, "CONSENT_POLICY_CHANGED");
    const [version] = await tx.select().from(schema.consentVersionTable).where(and(eq(schema.consentVersionTable.id, input.versionId), eq(schema.consentVersionTable.policyKey, CONSENT_POLICY_KEY))).for("update");
    if (!version) throw new CustomError("Consent version not found", 404);
    if (version.publishedAt) throw new CustomError("Create a new version to republish historical content", 409, "CONSENT_VERSION_PUBLISHED");
    const now = new Date();
    await tx.update(schema.consentVersionTable).set({ objectKey: input.objectKey, documentUrl: input.documentUrl, draftEncryptionKey: null, publishedAt: now, publishedByAccountId: input.actorId }).where(eq(schema.consentVersionTable.id, version.id));
    await tx.update(schema.consentPolicyTable).set({ currentVersionId: version.id, revision: policy.revision + 1, updatedAt: now }).where(eq(schema.consentPolicyTable.key, policy.key));
    await tx.insert(schema.consentAuditEventTable).values({ policyKey: policy.key, versionId: version.id, actorAccountId: input.actorId, action: "published", revision: policy.revision + 1, enforcementEnabled: policy.enforcementEnabled });
  });
}

export async function setConsentEnforcement(enabled: boolean, expectedPolicyRevision: number, actorId: string) {
  await db.transaction(async (tx) => {
    await tx.insert(schema.consentPolicyTable).values({ key: CONSENT_POLICY_KEY }).onConflictDoNothing();
    const [policy] = await tx.select().from(schema.consentPolicyTable).where(eq(schema.consentPolicyTable.key, CONSENT_POLICY_KEY)).for("update");
    if (policy.revision !== expectedPolicyRevision) throw new CustomError("Consent policy changed", 409, "CONSENT_POLICY_CHANGED");
    if (enabled && !policy.currentVersionId) throw new CustomError("Publish a consent version first", 409, "CONSENT_UNAVAILABLE");
    if (policy.enforcementEnabled === enabled) return;
    await tx.update(schema.consentPolicyTable).set({ enforcementEnabled: enabled, revision: policy.revision + 1, updatedAt: new Date() }).where(eq(schema.consentPolicyTable.key, policy.key));
    await tx.insert(schema.consentAuditEventTable).values({ policyKey: policy.key, versionId: policy.currentVersionId, actorAccountId: actorId, action: enabled ? "enforcement_enabled" : "enforcement_disabled", revision: policy.revision + 1, enforcementEnabled: enabled });
  });
  return getConsentPolicy();
}

export async function acceptConsent(userId: string, versionId: string, documentSha256: string) {
  await db.transaction(async (tx) => {
    const [policy] = await tx.select().from(schema.consentPolicyTable).where(eq(schema.consentPolicyTable.key, CONSENT_POLICY_KEY)).for("share");
    if (!policy?.currentVersionId) throw new CustomError("Consent is unavailable", 503, "CONSENT_UNAVAILABLE");
    if (policy.currentVersionId !== versionId) throw new CustomError("Consent version changed", 409, "CONSENT_VERSION_CHANGED");
    const version = await tx.query.consentVersionTable.findFirst({ where: eq(schema.consentVersionTable.id, versionId) });
    if (!version?.publishedAt || version.documentSha256 !== documentSha256) throw new CustomError("Consent version changed", 409, "CONSENT_VERSION_CHANGED");
    const [user] = await tx.select({ id: schema.userTable.id }).from(schema.userTable).where(eq(schema.userTable.id, userId)).for("update");
    if (!user) throw new CustomError("App user required", 403, "APP_USER_REQUIRED");
    await tx.insert(schema.userConsentAcceptanceTable).values({ userId, versionId, documentSha256 }).onConflictDoNothing();
  });
  // Re-read: if another version published after commit, report the new outstanding requirement.
  return getConsentStatus(userId);
}
