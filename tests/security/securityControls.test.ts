import { describe, expect, it } from "vitest";
import { sha256Hex, type R2AccountConfig } from "@superapp/contracts";
import { AccountManager, BYTES_PER_GB, createStorageEngine, InMemoryR2Adapter } from "@superapp/storage-engine";
import { createApiApp, type WorkerEnv } from "@superapp/api-worker";

function makeSecurityApp() {
  const adapter = new InMemoryR2Adapter("acct_sec", "bucket_sec");
  const config: R2AccountConfig = {
    id: "r2_1",
    accountId: "acct_sec",
    bucketName: "bucket_sec",
    accessKeyId: "SECRET_ACCESS_KEY_ID_SHOULD_NEVER_LEAK",
    secretAccessKey: "SUPER_SECRET_R2_KEY_SHOULD_NEVER_LEAK",
    endpointUrl: "https://acct_sec.r2.cloudflarestorage.com",
    enabled: true,
    priority: 1,
    maxBytes: 9 * BYTES_PER_GB
  };
  const engine = createStorageEngine(new AccountManager([{ config, client: adapter }]));
  const app = createApiApp(engine);
  const env: WorkerEnv = {
    APP_ENV: "test",
    MAX_BUCKET_GB: "9",
    JWT_SECRET: "sec-test-jwt-secret-32-chars-minimum"
  };
  return { app, env, adapter };
}

async function call(
  app: ReturnType<typeof createApiApp>,
  env: WorkerEnv,
  method: string,
  path: string,
  body?: unknown,
  token?: string
) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers["authorization"] = `Bearer ${token}`;
  const res = await app.fetch(
    new Request(`https://api.test.local${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    }),
    env
  );
  return { status: res.status, text: await res.text() };
}

describe("Security Controls Verification", () => {
  it("prevents duplicate email/phone registration and never leaks R2 credentials", async () => {
    const { app, env } = makeSecurityApp();

    const r1 = await call(app, env, "POST", "/v1/auth/register", {
      displayName: "UserOne",
      email: "dup@example.com",
      phone: "+919000000001",
      password: "StrongPassword1!",
      deviceId: "dev_1"
    });
    expect(r1.status).toBe(201);
    const token = JSON.parse(r1.text).data.tokens.accessToken as string;

    const dupEmail = await call(app, env, "POST", "/v1/auth/register", {
      displayName: "UserTwo",
      email: "DUP@example.com",
      password: "StrongPassword1!",
      deviceId: "dev_2"
    });
    expect(dupEmail.status).toBe(409);

    const dupPhone = await call(app, env, "POST", "/v1/auth/register", {
      displayName: "UserThree",
      phone: "+919000000001",
      password: "StrongPassword1!",
      deviceId: "dev_3"
    });
    expect(dupPhone.status).toBe(409);

    const storageStatus = await call(app, env, "GET", "/v1/storage/accounts", undefined, token);
    expect(storageStatus.status).toBe(200);
    expect(storageStatus.text).not.toContain("SECRET_ACCESS_KEY_ID_SHOULD_NEVER_LEAK");
    expect(storageStatus.text).not.toContain("SUPER_SECRET_R2_KEY_SHOULD_NEVER_LEAK");
  });

  it("enforces private media authorization and token revocation on logout", async () => {
    const { app, env, adapter } = makeSecurityApp();

    const ownerRes = await call(app, env, "POST", "/v1/auth/register", {
      displayName: "Owner",
      email: "owner@example.com",
      password: "StrongPassword1!",
      deviceId: "dev_owner"
    });
    const ownerToken = JSON.parse(ownerRes.text).data.tokens.accessToken as string;

    const otherRes = await call(app, env, "POST", "/v1/auth/register", {
      displayName: "Attacker",
      email: "attacker@example.com",
      password: "StrongPassword1!",
      deviceId: "dev_attacker"
    });
    const otherToken = JSON.parse(otherRes.text).data.tokens.accessToken as string;

    const bytes = new TextEncoder().encode("private-secret-file");
    const init = JSON.parse(
      (
        await call(
          app,
          env,
          "POST",
          "/v1/media/upload/init",
          {
            fileName: "secret.txt",
            contentType: "text/plain",
            sizeBytes: bytes.byteLength,
            checksumSha256: await sha256Hex(bytes),
            category: "document"
          },
          ownerToken
        )
      ).text
    ).data;

    await adapter.putObject(init.objectKey, bytes);
    await call(
      app,
      env,
      "POST",
      "/v1/media/upload/complete",
      { objectId: init.objectId, reservationId: init.reservationId },
      ownerToken
    );

    const forbidden = await call(
      app,
      env,
      "GET",
      `/v1/media/${init.objectId}/download`,
      undefined,
      otherToken
    );
    expect(forbidden.status).toBe(403);

    // Logout revokes access token immediately
    const logout = await call(app, env, "POST", "/v1/auth/logout", {}, ownerToken);
    expect(logout.status).toBe(200);

    const afterLogout = await call(app, env, "GET", "/v1/users/me", undefined, ownerToken);
    expect(afterLogout.status).toBe(401);
  });
});
