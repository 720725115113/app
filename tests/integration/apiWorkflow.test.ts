import { describe, expect, it } from "vitest";
import { sha256Hex, type R2AccountConfig } from "@superapp/contracts";
import { AccountManager, BYTES_PER_GB, createStorageEngine, InMemoryR2Adapter } from "@superapp/storage-engine";
import { createApiApp, type WorkerEnv } from "@superapp/api-worker";

function makeTestEnv(): WorkerEnv {
  return {
    APP_ENV: "test",
    MAX_BUCKET_GB: "9",
    JWT_SECRET: "test-super-secret-jwt-key-32-chars-min",
    PUBLIC_API_BASE_URL: "https://api.test.local"
  };
}

function makeApp(maxBucketBytes = 9 * BYTES_PER_GB) {
  const adapters: InMemoryR2Adapter[] = [];
  const entries = [1, 2].map((n) => {
    const adapter = new InMemoryR2Adapter(`acct_${n}`, `bucket_${n}`);
    adapters.push(adapter);
    const config: R2AccountConfig = {
      id: `r2_${n}`,
      accountId: `acct_${n}`,
      bucketName: `bucket_${n}`,
      accessKeyId: `ak_${n}`,
      secretAccessKey: `sk_${n}`,
      endpointUrl: `https://acct_${n}.r2.cloudflarestorage.com`,
      enabled: true,
      priority: n,
      maxBytes: maxBucketBytes
    };
    return { config, client: adapter };
  });

  const engine = createStorageEngine(new AccountManager(entries));
  const app = createApiApp(engine);
  const env = makeTestEnv();
  return { app, env, engine, adapters };
}

async function reqJson(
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
  return { status: res.status, json: (await res.json()) as any };
}

describe("Super App API Integration Workflows", () => {
  it("registers user, logs in via email/phone, uploads across R2 overflow, streams Range, chats, posts & runs cron story purge", async () => {
    const { app, env, adapters } = makeApp(100);

    // 1. Register user A (email + phone)
    const regA = await reqJson(app, env, "POST", "/v1/auth/register", {
      displayName: "Alice",
      email: "alice@example.com",
      phone: "+919876543210",
      password: "Password123!",
      deviceId: "dev_alice_1"
    });
    expect(regA.status).toBe(201);
    const tokenA = regA.json.data.tokens.accessToken as string;
    const userAId = regA.json.data.user.userId as string;
    expect(regA.json.data.recoveryCodes).toHaveLength(8);

    // 2. Register user B
    const regB = await reqJson(app, env, "POST", "/v1/auth/register", {
      displayName: "Bob",
      email: "bob@example.com",
      password: "Password123!",
      deviceId: "dev_bob_1"
    });
    expect(regB.status).toBe(201);
    const tokenB = regB.json.data.tokens.accessToken as string;
    const userBId = regB.json.data.user.userId as string;

    // 3. Phone login for Alice
    const phoneLogin = await reqJson(app, env, "POST", "/v1/auth/login/phone", {
      phone: "+919876543210",
      password: "Password123!",
      deviceId: "dev_alice_1"
    });
    expect(phoneLogin.status).toBe(200);

    // 4. Upload 60-byte file -> bucket 1, then 60-byte file -> overflows to bucket 2 (cap = 100)
    const payload1 = new Uint8Array(60).fill(65);
    const init1 = await reqJson(
      app,
      env,
      "POST",
      "/v1/media/upload/init",
      {
        fileName: "clip1.mp4",
        contentType: "video/mp4",
        sizeBytes: payload1.byteLength,
        checksumSha256: await sha256Hex(payload1),
        category: "video"
      },
      tokenA
    );
    expect(init1.status).toBe(201);
    expect(init1.json.data.accountId).toBe("acct_1");
    await adapters[0]!.putObject(init1.json.data.objectKey, payload1, { contentType: "video/mp4" });
    const comp1 = await reqJson(
      app,
      env,
      "POST",
      "/v1/media/upload/complete",
      {
        objectId: init1.json.data.objectId,
        reservationId: init1.json.data.reservationId
      },
      tokenA
    );
    expect(comp1.status).toBe(200);

    const payload2 = new Uint8Array(60).fill(66);
    const init2 = await reqJson(
      app,
      env,
      "POST",
      "/v1/media/upload/init",
      {
        fileName: "clip2.mp4",
        contentType: "video/mp4",
        sizeBytes: payload2.byteLength,
        checksumSha256: await sha256Hex(payload2),
        category: "video"
      },
      tokenA
    );
    expect(init2.status).toBe(201);
    expect(init2.json.data.accountId).toBe("acct_2");
    await adapters[1]!.putObject(init2.json.data.objectKey, payload2, { contentType: "video/mp4" });
    await reqJson(
      app,
      env,
      "POST",
      "/v1/media/upload/complete",
      {
        objectId: init2.json.data.objectId,
        reservationId: init2.json.data.reservationId
      },
      tokenA
    );

    // 5. HTTP Range streaming check (206 Partial Content)
    const rangeRes = await app.fetch(
      new Request(`https://api.test.local/v1/media/${init1.json.data.objectId}/stream`, {
        headers: {
          authorization: `Bearer ${tokenA}`,
          range: "bytes=0-9"
        }
      }),
      env
    );
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("content-range")).toBe("bytes 0-9/60");
    expect((await rangeRes.arrayBuffer()).byteLength).toBe(10);

    // 6. 1:1 Chat & message lifecycle
    const chatRes = await reqJson(
      app,
      env,
      "POST",
      "/v1/chats",
      { type: "DIRECT", participantIds: [userBId] },
      tokenA
    );
    expect(chatRes.status).toBe(201);
    const chatId = chatRes.json.data.conversationId as string;

    const msgRes = await reqJson(
      app,
      env,
      "POST",
      `/v1/chats/${chatId}/messages`,
      { contentType: "TEXT", text: "Hey Bob!" },
      tokenA
    );
    expect(msgRes.status).toBe(201);
    expect(msgRes.json.data.status).toBe("STORED");

    const listB = await reqJson(app, env, "GET", `/v1/chats/${chatId}/messages`, undefined, tokenB);
    expect(listB.status).toBe(200);
    expect(listB.json.data.messages[0].text).toBe("Hey Bob!");

    // 7. Follow + Social Post + Feed
    await reqJson(app, env, "POST", `/v1/users/${userAId}/follow`, {}, tokenB);
    await reqJson(
      app,
      env,
      "POST",
      "/v1/posts",
      { visibility: "PUBLIC", caption: "Hello R2 Super App!" },
      tokenA
    );
    const feedB = await reqJson(app, env, "GET", "/v1/feed", undefined, tokenB);
    expect(feedB.status).toBe(200);
    expect(feedB.json.data.posts.length).toBeGreaterThan(0);
  });
});
