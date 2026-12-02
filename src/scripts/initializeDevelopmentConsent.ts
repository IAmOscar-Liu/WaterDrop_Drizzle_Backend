import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq, sql } from "drizzle-orm";
import * as schema from "../db/schema";

// Explicit operational command. It imports a published local version, never
// creates acceptances, and refuses to replace an existing different dev policy.
async function main() {
  const versionId = process.argv
    .find((arg) => arg.startsWith("--version-id="))
    ?.slice("--version-id=".length);
  if (
    !versionId ||
    !/^[0-9a-f-]{36}$/i.test(versionId) ||
    !process.argv.includes("--enable-enforcement")
  ) {
    throw new Error(
      "Required: --version-id=<published-local-UUID> --enable-enforcement",
    );
  }
  const local = dotenv.parse(await readFile(".env.local"));
  const development = dotenv.parse(await readFile(".env.development"));
  if (
    !local.DATABASE_URL ||
    !development.DATABASE_URL ||
    local.DATABASE_URL === development.DATABASE_URL ||
    development.R2_BUCKET !== "waterdrop-storage-dev"
  ) {
    throw new Error("Invalid local/development configuration");
  }
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(
      new URL(local.DATABASE_URL).hostname,
    )
  )
    throw new Error("Source must be the local database");
  if (
    ["localhost", "127.0.0.1", "[::1]"].includes(
      new URL(development.DATABASE_URL).hostname,
    )
  )
    throw new Error("Target must be the development database");
  const staging = dotenv.parse(await readFile(".env.stg"));
  if (development.DATABASE_URL === staging.DATABASE_URL)
    throw new Error("Development must not target staging");
  process.env.NODE_ENV = "development";
  dotenv.config({ path: ".env.development", override: true, quiet: true });
  const { consentStorage, hashConsent, validateConsentHtml } =
    await import("../lib/consentStorage");
  const sourceClient = postgres(local.DATABASE_URL, { max: 1 });
  const targetClient = postgres(development.DATABASE_URL, {
    max: 1,
    ssl: { rejectUnauthorized: false },
  });
  const source = drizzle(sourceClient, { schema }),
    target = drizzle(targetClient, { schema });
  try {
    const sourcePolicy = await source.query.consentPolicyTable.findFirst({
      where: eq(schema.consentPolicyTable.key, "user-consent"),
    });
    const document = await source.query.consentVersionTable.findFirst({
      where: eq(schema.consentVersionTable.id, versionId),
    });
    if (
      sourcePolicy?.currentVersionId !== versionId ||
      !document?.publishedAt ||
      !document.documentUrl ||
      document.draftEncryptionKey
    )
      throw new Error("Source must be the currently published local agreement");
    if (!document.objectKey.startsWith("consent/local-development/published/"))
      throw new Error("Unexpected document namespace");
    const expectedUrl = `${development.R2_PUBLIC_URL?.replace(/\/$/, "")}/${document.objectKey}`;
    if (document.documentUrl !== expectedUrl)
      throw new Error(
        "Document does not belong to the development R2 configuration",
      );
    const bytes = validateConsentHtml(
      await consentStorage.get(document.objectKey),
    );
    if (
      hashConsent(bytes) !== document.documentSha256 ||
      bytes.length !== document.byteSize
    )
      throw new Error("R2 document verification failed");
    const publicResponse = await fetch(document.documentUrl, {
      signal: AbortSignal.timeout(15_000),
    });
    if (
      !publicResponse.ok ||
      hashConsent(Buffer.from(await publicResponse.arrayBuffer())) !==
        document.documentSha256
    )
      throw new Error("Public document verification failed");
    const result = await target.transaction(async (tx) => {
      await tx
        .insert(schema.consentPolicyTable)
        .values({ key: "user-consent" })
        .onConflictDoNothing();
      const [policy] = await tx
        .select()
        .from(schema.consentPolicyTable)
        .where(eq(schema.consentPolicyTable.key, "user-consent"))
        .for("update");
      if (policy.currentVersionId && policy.currentVersionId !== versionId)
        throw new Error(
          "Development already has a different live agreement; use explicit admin publishing instead",
        );
      const existing = await tx.query.consentVersionTable.findFirst({
        where: eq(schema.consentVersionTable.id, versionId),
      });
      if (
        existing &&
        (existing.policyKey !== document.policyKey ||
          existing.documentSha256 !== document.documentSha256 ||
          existing.documentUrl !== document.documentUrl ||
          !existing.publishedAt)
      )
        throw new Error("Existing version conflicts with source document");
      const now = new Date();
      if (!existing)
        await tx.insert(schema.consentVersionTable).values({
          id: document.id,
          policyKey: document.policyKey,
          version: document.version,
          title: document.title,
          locale: document.locale,
          objectKey: document.objectKey,
          documentUrl: document.documentUrl,
          documentSha256: document.documentSha256,
          byteSize: document.byteSize,
          contentType: document.contentType,
          publishedAt: now,
          createdByAccountId: null,
          publishedByAccountId: null,
        });
      let revision = policy.revision;
      if (policy.currentVersionId !== versionId) {
        revision++;
        await tx
          .update(schema.consentPolicyTable)
          .set({ currentVersionId: versionId, revision, updatedAt: now })
          .where(eq(schema.consentPolicyTable.key, "user-consent"));
        await tx
          .insert(schema.consentAuditEventTable)
          .values({
            policyKey: "user-consent",
            versionId,
            actorAccountId: null,
            action: "published",
            revision,
            enforcementEnabled: policy.enforcementEnabled,
          });
      }
      if (!policy.enforcementEnabled) {
        revision++;
        await tx
          .update(schema.consentPolicyTable)
          .set({ enforcementEnabled: true, revision, updatedAt: now })
          .where(eq(schema.consentPolicyTable.key, "user-consent"));
        await tx
          .insert(schema.consentAuditEventTable)
          .values({
            policyKey: "user-consent",
            versionId,
            actorAccountId: null,
            action: "enforcement_enabled",
            revision,
            enforcementEnabled: true,
          });
      }
      const [counts] = await tx.execute<{
        user_count: number;
        accepted_count: number;
      }>(
        sql`select count(*)::int as user_count, count(a.id)::int as accepted_count from users u left join user_consent_acceptances a on a.user_id=u.id and a.version_id=${versionId}::uuid`,
      );
      return {
        revision,
        ...counts,
        changed:
          policy.currentVersionId !== versionId || !policy.enforcementEnabled,
      };
    });
    const [legacy] = await target.execute<{ retained: boolean }>(
      sql`select exists(select 1 from information_schema.columns where table_schema='public' and table_name='users' and column_name='terms_accepted_at') as retained`,
    );
    const receipt = {
      verifiedAt: new Date().toISOString(),
      environment: "development",
      migration: "drizzle/dev/0077_eager_slyde.sql",
      sourceEnvironment: "local",
      versionId,
      version: document.version,
      title: document.title,
      documentUrl: document.documentUrl,
      documentSha256: document.documentSha256,
      byteSize: document.byteSize,
      enforcementEnabled: true,
      policyRevision: result.revision,
      appUserCount: result.user_count,
      acceptedCurrentVersionCount: result.accepted_count,
      requiresConsentCount: result.user_count - result.accepted_count,
      acceptancesCreatedOrDeleted: 0,
      legacyTimestampRetained: legacy.retained,
      changed: result.changed,
      backendDeploymentRequired: true,
    };
    await writeFile(
      path.resolve(
        "docs/operations/USER_CONSENT_DEVELOPMENT_ROLLOUT_2026-12-02.json",
      ),
      JSON.stringify(receipt, null, 2) + "\n",
    );
    console.log(JSON.stringify(receipt, null, 2));
  } finally {
    await Promise.all([sourceClient.end(), targetClient.end()]);
  }
}
main().catch((error) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Development consent initialization failed",
  );
  process.exitCode = 1;
});
