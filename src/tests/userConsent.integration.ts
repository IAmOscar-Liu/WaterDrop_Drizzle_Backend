import bcrypt from "bcrypt";
import "../lib/env";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { mock } from "node:test";
import { eq } from "drizzle-orm";
import app from "../app";
import db, { client } from "../lib/initDB";
import * as schema from "../db/schema";
import { consentStorage, hashConsent, validateConsentHtml, encryptConsentDraft, decryptConsentDraft } from "../lib/consentStorage";
import { generateToken } from "../lib/token";
import { fixtureToken } from "./accountSessionFixture";
import { serializeFailure } from "../lib/errorPolicy";
import { swaggerSpec } from "../lib/swagger";

async function run() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TEST_DATABASE_MANAGED, "true");
  const storage = new Map<string, Buffer>();
  const put = mock.method(consentStorage, "put", async (key: string, bytes: Buffer) => {
    const existing = storage.get(key);
    if (existing && !existing.equals(bytes)) throw new Error("Overwrite attempted");
    storage.set(key, Buffer.from(bytes)); return `https://consent.example.test/${key}`;
  });
  const get = mock.method(consentStorage, "get", async (key: string) => {
    const bytes = storage.get(key); if (!bytes) throw new Error("Object not found"); return Buffer.from(bytes);
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = async (path: string, method = "GET", body?: unknown, token?: string) => {
    const response = await fetch(origin + path, { method, redirect: "manual", headers: {
      ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text, headers: response.headers };
  };
  const html = await readFile("src/assets/html/local-development/user-consent.html");
  const upload = async (version: string, token: string, bytes: Buffer = html, filename = "terms.html") => {
    const form = new FormData(); form.set("version", version); form.set("title", "用戶同意書"); form.set("file", new Blob([new Uint8Array(bytes)], { type: "text/html" }), filename);
    return request("/api/admin/user-consent/versions", "POST", form, token);
  };
  try {
    for (const frontendOrigin of ["https://dev-admin.waterdropping.com", "https://stg-admin.waterdropping.com", "https://dev.waterdropping.com", "https://stg.waterdropping.com"]) {
      const response = await fetch(`${origin}/api/test`, { headers: { Origin: frontendOrigin } });
      assert.equal(response.headers.get("Access-Control-Allow-Origin"), frontendOrigin);
      assert.equal(response.headers.get("Access-Control-Allow-Credentials"), "true");
      assert.match(response.headers.get("Access-Control-Expose-Headers")!, /X-Request-ID/);
      const preflight = await fetch(`${origin}/api/admin/user-consent`, { method: "OPTIONS", headers: { Origin: frontendOrigin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization,content-type" } });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), frontendOrigin);
      assert.match(preflight.headers.get("Access-Control-Allow-Headers")!, /authorization/);
    }
    const deniedOrigin = await fetch(`${origin}/api/test`, { headers: { Origin: "https://untrusted.example" } });
    assert.equal(deniedOrigin.headers.get("Access-Control-Allow-Origin"), null);

    const [user] = await db.insert(schema.userTable).values({ email: `${randomUUID()}@example.test`, oauthProvider: "google", oauthId: randomUUID(), referralCode: randomUUID() }).returning();
    const token = generateToken(user)!;
    const adminClientPassword = "Admin-client-test-123!";
    const accountPasswordHash = await bcrypt.hash(adminClientPassword, 10);
    const [admin] = await db.insert(schema.accountTable).values({ email: `${randomUUID()}@example.test`, password: accountPasswordHash, role: "admin" }).returning();
    const adminToken = await fixtureToken(admin);
    const [seller] = await db.insert(schema.accountTable).values({ email: `${randomUUID()}@example.test`, password: accountPasswordHash, role: "seller", name: "Seller", realName: "王小明", phone: "0912345678", emailVerifiedAt: new Date(), profileCompletedAt: new Date() }).returning();
    const sellerToken = await fixtureToken(seller);
    const [group] = await db.insert(schema.accountGroupTable).values({ parentId: seller.id }).returning();
    const [employee] = await db.insert(schema.accountTable).values({ email: `${randomUUID()}@example.test`, password: accountPasswordHash, role: "employee", accountGroupId: group.id }).returning();
    const employeeToken = await fixtureToken(employee);
    for (const forbidden of [seller, employee]) {
      const beforeSessions = await db.select().from(schema.accountSessionTable).where(eq(schema.accountSessionTable.accountId, forbidden.id));
      const deniedLogin = await request("/api/admin/account/admin-login", "POST", { email: forbidden.email, password: adminClientPassword });
      assert.equal(deniedLogin.status, 403);
      assert.equal(deniedLogin.body.code, "ADMIN_ROLE_REQUIRED");
      assert.equal(deniedLogin.headers.get("set-cookie"), null);
      assert.equal((await db.select().from(schema.accountSessionTable).where(eq(schema.accountSessionTable.accountId, forbidden.id))).length, beforeSessions.length);
    }
    const adminClientLogin = await request("/api/admin/account/admin-login", "POST", { email: admin.email, password: adminClientPassword });
    assert.equal(adminClientLogin.status, 200);
    assert.equal(adminClientLogin.body.data.user.role, "admin");
    assert.ok(adminClientLogin.headers.get("set-cookie")?.includes("HttpOnly"));
    assert.equal((await request("/api/admin/account/me", "GET", undefined, adminClientLogin.body.data.token)).body.data.role, "admin");
    assert.equal((await request("/api/admin/account/admin-login", "POST", { email: admin.email, password: "wrong" })).status, 404);
    assert.equal((await request("/api/admin/account/login", "POST", { email: seller.email, password: adminClientPassword })).status, 200);

    assert.equal((await request("/api/user-consent/current")).body.data.currentVersion, null);
    assert.equal((await request("/api/user-consent/status", "GET", undefined, token)).body.data.requiresConsent, false);
    assert.equal((await request("/api/admin/user-consent")).status, 401);
    for (const other of [token, sellerToken, employeeToken]) {
      assert.equal((await request("/api/admin/user-consent", "GET", undefined, other)).status, 403);
      assert.equal((await upload("unauthorized", other)).status, 403);
    }
    assert.equal((await request("/api/user-consent/status", "GET", undefined, adminToken)).status, 403);
    assert.equal((await request("/api/admin/user-consent/enforcement", "PUT", { enabled: true, expectedPolicyRevision: 0 }, adminToken)).status, 409);
    assert.equal((await upload("invalid", adminToken, Buffer.from("not HTML"))).status, 400);
    assert.equal((await upload("invalid", adminToken, html, "terms.pdf")).status, 400);
    assert.equal((await upload("too-big", adminToken, Buffer.alloc(2 * 1024 * 1024 + 1))).status, 413);
    assert.throws(() => validateConsentHtml(Buffer.from([0xff, 0xfe])));
    assert.throws(() => validateConsentHtml(Buffer.from('<html><body><script src="https://evil.test/a.js"></script></body></html>')));
    assert.equal(/<script\b/i.test(html.toString()), false);
    assert.throws(() => validateConsentHtml(Buffer.from('<html><body><script>window.alert(1)</script></body></html>')));
    assert.throws(() => validateConsentHtml(Buffer.from('<html><body onload="alert(1)">Terms</body></html>')));
    assert.throws(() => validateConsentHtml(Buffer.from('<html><body><a href="javascript:alert(1)">Terms</a></body></html>')));
    const encrypted = encryptConsentDraft(html);
    assert.deepEqual(decryptConsentDraft(encrypted.bytes, encrypted.encryptionKey), html);
    const tampered = Buffer.from(encrypted.bytes); tampered[30] ^= 1;
    assert.throws(() => decryptConsentDraft(tampered, encrypted.encryptionKey));
    const uploaded = await upload("v1", adminToken);
    assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
    const v1 = uploaded.body.data;
    assert.equal(v1.draftEncryptionKey, undefined); assert.equal(v1.objectKey, undefined); assert.equal(v1.documentUrl, null);
    assert.equal((await upload("v1", adminToken)).status, 409);
    assert.equal((await request("/api/user-consent/current")).body.data.currentVersion, null);
    const draft = await db.query.consentVersionTable.findFirst({ where: eq(schema.consentVersionTable.id, v1.id) });
    assert.ok(!storage.get(draft!.objectKey)!.includes(Buffer.from("<html")));
    const preview = await request(`/api/admin/user-consent/versions/${v1.id}/preview`, "GET", undefined, adminToken);
    assert.equal(preview.status, 200); assert.equal(preview.body, html.toString()); assert.ok(preview.headers.get("content-security-policy")?.includes("sandbox"));
    assert.equal((await request(`/api/admin/user-consent/versions/${v1.id}/preview`, "GET", undefined, token)).status, 403);
    const publish = (id: string, revision: number) => request(`/api/admin/user-consent/versions/${id}/publish`, "POST", { expectedPolicyRevision: revision }, adminToken);
    assert.equal((await publish(v1.id, 0)).status, 200);
    assert.equal((await publish(v1.id, 0)).body.data.policyRevision, 1);
    const current = await request("/api/user-consent/current");
    assert.equal(current.headers.get("cache-control"), "no-store");
    assert.equal(current.body.data.currentVersion.id, v1.id);
    assert.equal(current.body.data.currentVersion.draftEncryptionKey, undefined);
    const alias = await request("/api/file/user-consent");
    assert.equal(alias.status, 302); assert.equal(alias.headers.get("location"), current.body.data.currentVersion.documentUrl);
    assert.equal((await request("/api/auth/terms-accepted-at", "POST", {}, token)).status, 404);
    assert.equal((await db.select().from(schema.userConsentAcceptanceTable)).length, 0);
    assert.equal((await request("/api/admin/user-consent/enforcement", "PUT", { enabled: true, expectedPolicyRevision: 1 }, adminToken)).status, 200);
    const blocked = await request("/api/product/list", "GET", undefined, token);
    assert.equal(blocked.status, 403); assert.equal(blocked.body.code, "CONSENT_REQUIRED");
    assert.equal((await request("/api/auth/profile", "GET", undefined, token)).body.data.consent.requiresConsent, true);
    const login = await request("/api/auth/login", "POST", { oauthProvider: user.oauthProvider, oauthId: user.oauthId, email: user.email });
    assert.equal(login.status, 200);
    assert.equal(login.body.data.user.consent.requiresConsent, true);
    assert.equal("termsAcceptedAt" in login.body.data.user, false);
    assert.equal("termsAcceptedAt" in (await request("/api/auth/profile", "GET", undefined, token)).body.data, false);
    assert.equal(JSON.parse(Buffer.from(login.body.data.token.split(".")[1], "base64url").toString()).data.consent, undefined);
    assert.equal((await request("/api/system/bank-list", "GET", undefined, token)).status, 200);
    assert.equal((await request("/api/auth/device-token", "DELETE", { deviceId: "unknown" }, token)).status, 200);
    assert.equal((await request("/api/auth/terms-accepted-at", "POST", {}, token)).status, 404);
    assert.equal((await request("/api/admin/system/bank-list", "GET", undefined, adminToken)).status, 200);
    const acceptBody = { versionId: v1.id, documentSha256: v1.documentSha256, agreed: true };
    for (const body of [{}, { ...acceptBody, agreed: false }, { ...acceptBody, userId: user.id }, { ...acceptBody, acceptedAt: new Date().toISOString() }]) {
      assert.equal((await request("/api/user-consent/accept", "POST", body, token)).status, 400);
    }
    assert.equal((await request("/api/user-consent/accept", "POST", { ...acceptBody, documentSha256: "0".repeat(64) }, token)).status, 409);
    assert.equal((await request("/api/user-consent/accept", "POST", acceptBody, adminToken)).status, 403);
    const accepted = await Promise.all([request("/api/user-consent/accept", "POST", acceptBody, token), request("/api/user-consent/accept", "POST", acceptBody, token)]);
    assert.deepEqual(accepted.map((result) => result.status), [200, 200]);
    assert.equal(accepted[0].body.data.acceptedAt, accepted[1].body.data.acceptedAt);
    assert.equal(accepted[0].body.data.requiresConsent, false);
    assert.equal((await db.select().from(schema.userConsentAcceptanceTable)).length, 1);
    assert.equal((await request("/api/product/list", "GET", undefined, token)).status, 200);
    const v2 = (await upload("v2", adminToken)).body.data;
    // An already-open App stream must close after a new requirement is published.
    const abort = new AbortController();
    const stream = await fetch(origin + "/api/notification/events", { headers: { Authorization: `Bearer ${token}` }, signal: abort.signal });
    assert.equal(stream.status, 200);
    const reader = stream.body!.getReader();
    const initial = new TextDecoder().decode((await reader.read()).value);
    assert.ok(initial.includes("stream.ready"));
    try {
      assert.equal((await publish(v2.id, 1)).status, 409);
      assert.equal((await publish(v2.id, 2)).status, 200);
      const readUntilReset = async () => {
        let text = initial;
        while (!text.includes("consent_required")) {
          const chunk = await reader.read(); if (chunk.done) break;
          text += new TextDecoder().decode(chunk.value);
        }
        return text;
      };
      const timer = setTimeout(() => abort.abort(), 6000);
      try { assert.ok((await readUntilReset()).includes('"reason":"consent_required"')); }
      finally { clearTimeout(timer); }
    } finally { abort.abort(); }
    assert.equal((await request("/api/product/list", "GET", undefined, token)).body.code, "CONSENT_REQUIRED");
    assert.equal((await request("/api/user-consent/accept", "POST", acceptBody, token)).body.code, "CONSENT_VERSION_CHANGED");
    assert.equal((await publish(v1.id, 3)).status, 409);
    assert.equal((await db.select().from(schema.userConsentAcceptanceTable)).length, 1);
    const versionList = await request("/api/admin/user-consent/versions?status=published&limit=1&page=1", "GET", undefined, adminToken);
    assert.equal(versionList.body.data.total, 2); assert.equal(versionList.body.data.versions.length, 1);
    assert.equal(JSON.stringify(versionList.body).includes("draftEncryptionKey"), false);
    // Concurrent acceptance/publication records only the submitted version, never the new one.
    const v3 = (await upload("v3", adminToken)).body.data;
    const race = await Promise.all([request("/api/user-consent/accept", "POST", { versionId: v2.id, documentSha256: v2.documentSha256, agreed: true }, token), publish(v3.id, 3)]);
    assert.ok([200, 409].includes(race[0].status)); assert.equal(race[1].status, 200);
    assert.equal((await db.query.userConsentAcceptanceTable.findFirst({ where: eq(schema.userConsentAcceptanceTable.versionId, v3.id) })), undefined);
    assert.equal((await request("/api/user-consent/status", "GET", undefined, token)).body.data.requiresConsent, true);
    // Integrity/storage failures leave the published pointer untouched.
    const bad = (await upload("corrupt", adminToken)).body.data;
    const badRow = await db.query.consentVersionTable.findFirst({ where: eq(schema.consentVersionTable.id, bad.id) });
    storage.set(badRow!.objectKey, Buffer.alloc(32));
    assert.equal((await publish(bad.id, 4)).status, 503);
    assert.equal((await request("/api/user-consent/current")).body.data.currentVersion.id, v3.id);
    assert.equal((await request("/api/admin/user-consent/enforcement", "PUT", { enabled: false, expectedPolicyRevision: 3 }, adminToken)).status, 409);
    assert.equal((await request("/api/admin/user-consent/enforcement", "PUT", { enabled: false, expectedPolicyRevision: 4 }, adminToken)).status, 200);
    assert.equal((await request("/api/product/list", "GET", undefined, token)).status, 200);
    assert.equal((await db.select().from(schema.consentAuditEventTable)).length, 5);
    const previousEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      const failure = serializeFailure({ code: "CONSENT_REQUIRED", statusCode: 403, message: "internal diagnostic" });
      assert.equal(failure.code, "CONSENT_REQUIRED");
      assert.equal(failure.message, "Please accept the current user agreement to continue");
    } finally { process.env.NODE_ENV = previousEnv; }
    assert.ok((swaggerSpec as any).paths["/api/admin/user-consent/versions/{id}/publish"].post);
    console.log("User consent integration tests passed (storage mocked; disposable DB).");
  } finally {
    put.mock.restore(); get.mock.restore();
    server.closeAllConnections(); server.close(); await client.end();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
