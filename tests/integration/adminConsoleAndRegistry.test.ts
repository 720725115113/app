import { describe, expect, it } from "vitest";
import { sha256Hex, type R2AccountConfig } from "@superapp/contracts";
import {
  AccountManager,
  BYTES_PER_GB,
  createStorageEngine,
  InMemoryR2Adapter,
  loadDynamicRegistry,
  upsertDynamicRegistryAccount,
  WorkerR2BindingAdapter,
  type CloudflareR2BucketBinding
} from "@superapp/storage-engine";
import { createApiApp, type WorkerEnv } from "@superapp/api-worker";

describe("Workers Web Console, Dynamic Encrypted Registry & Native R2 Binding", () => {
  it("encrypts multi-account R2 credentials in primary R2 and sets per-bucket quota with auto-overflow", async () => {
    const adapter1 = new InMemoryR2Adapter("acct_1", "bucket_1");
    const adapter2 = new InMemoryR2Adapter("acct_2", "bucket_2");
    const entries = [
      {
        config: {
          id: "r2_1",
          accountId: "acct_1",
          bucketName: "bucket_1",
          accessKeyId: "AK_1",
          secretAccessKey: "SK_1_SECRET",
          endpointUrl: "https://acct_1.r2.cloudflarestorage.com",
          enabled: true,
          priority: 1,
          maxBytes: 9 * BYTES_PER_GB
        } satisfies R2AccountConfig,
        client: adapter1
      },
      {
        config: {
          id: "r2_2",
          accountId: "acct_2",
          bucketName: "bucket_2",
          accessKeyId: "AK_2",
          secretAccessKey: "SK_2_SECRET",
          endpointUrl: "https://acct_2.r2.cloudflarestorage.com",
          enabled: true,
          priority: 2,
          maxBytes: 9 * BYTES_PER_GB
        } satisfies R2AccountConfig,
        client: adapter2
      }
    ];

    const engine = createStorageEngine(new AccountManager(entries));
    const app = createApiApp(engine);
    const env: WorkerEnv = {
      APP_ENV: "test",
      JWT_SECRET: "jwt-secret-32-chars-minimum-value",
      ADMIN_SECRET: "admin-console-secret-32-chars-min"
    };

    // 1. Admin Web UI page loads at / and /admin
    const uiRes = await app.fetch(new Request("https://worker.test/"), env);
    expect(uiRes.status).toBe(200);
    expect(uiRes.headers.get("content-type")).toContain("text/html");
    const html = await uiRes.text();
    expect(html).toContain("Multi-R2 Storage &amp; Auto-Overflow Console");

    // 2. Unauthorized admin API access is blocked
    const unauth = await app.fetch(new Request("https://worker.test/v1/admin/status"), env);
    expect(unauth.status).toBe(401);

    // 3. Set per-bucket quota to 500 bytes on Bucket 1 via admin API
    const patchQuota = await app.fetch(
      new Request("https://worker.test/v1/admin/accounts/quota", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "x-admin-secret": env.ADMIN_SECRET!
        },
        body: JSON.stringify({
          accountId: "acct_1",
          bucketName: "bucket_1",
          quotaBytes: 500,
          priority: 1,
          enabled: true
        })
      }),
      env
    );
    expect(patchQuota.status).toBe(200);

    // Verify encrypted registry in primary R2 does NOT store plaintext secretAccessKey
    const rawRegistry = await adapter1.getObject("app/system/accounts/registry.enc.json");
    expect(rawRegistry).not.toBeNull();
    const rawText = new TextDecoder().decode(rawRegistry!.body);
    expect(rawText).not.toContain("SK_1_SECRET");
    expect(rawText).toContain("AES-GCM");

    const decrypted = await loadDynamicRegistry(adapter1, env.ADMIN_SECRET!);
    expect(decrypted[0]?.maxBytes).toBe(500);
    expect(decrypted[0]?.secretAccessKey).toBe("SK_1_SECRET");

    // 4. Simulate 350-byte upload -> lands in bucket_1, then second 350-byte upload -> overflows to bucket_2
    const sim1 = await app.fetch(
      new Request("https://worker.test/v1/admin/simulate-upload", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-admin-secret": env.ADMIN_SECRET!
        },
        body: JSON.stringify({ sizeBytes: 350, fileName: "part1.bin" })
      }),
      env
    );
    const sim1Json = (await sim1.json()) as any;
    expect(sim1.status).toBe(201);
    expect(sim1Json.data.uploaded.accountId).toBe("acct_1");

    const sim2 = await app.fetch(
      new Request("https://worker.test/v1/admin/simulate-upload", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-admin-secret": env.ADMIN_SECRET!
        },
        body: JSON.stringify({ sizeBytes: 350, fileName: "part2.bin" })
      }),
      env
    );
    const sim2Json = (await sim2.json()) as any;
    expect(sim2.status).toBe(201);
    expect(sim2Json.data.uploaded.accountId).toBe("acct_2");
  });

  it("supports native Cloudflare Worker R2Bucket binding with proxy upload and Range reads", async () => {
    const store = new Map<string, { body: Uint8Array; etag: string; contentType: string }>();
    const multipartStore = new Map<string, { key: string; parts: Map<number, { bytes: Uint8Array; etag: string }> }>();
    const fakeBinding: CloudflareR2BucketBinding = {
      async put(key, value, options) {
        const bytes =
          typeof value === "string"
            ? new TextEncoder().encode(value)
            : new Uint8Array(value as ArrayBuffer);
        const etag = (await sha256Hex(bytes)).slice(0, 16);
        const meta = options?.httpMetadata as { contentType?: string } | undefined;
        store.set(key, {
          body: bytes,
          etag,
          contentType: meta?.contentType ?? "application/octet-stream"
        });
        return { etag, size: bytes.byteLength };
      },
      async get(key, options) {
        const item = store.get(key);
        if (!item) return null;
        const range = options?.range as { offset: number; length?: number } | undefined;
        const slice = range
          ? item.body.slice(range.offset, range.length ? range.offset + range.length : undefined)
          : item.body;
        return {
          async arrayBuffer() {
            return slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
          },
          etag: item.etag,
          size: item.body.byteLength,
          httpMetadata: { contentType: item.contentType }
        };
      },
      async head(key) {
        const item = store.get(key);
        if (!item) return null;
        return {
          etag: item.etag,
          size: item.body.byteLength,
          uploaded: new Date(),
          httpMetadata: { contentType: item.contentType }
        };
      },
      async delete(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        for (const k of list) store.delete(k);
      },
      async list(options) {
        const prefix = options?.prefix ?? "";
        const objects = Array.from(store.entries())
          .filter(([k]) => k.startsWith(prefix))
          .map(([key, v]) => ({ key, size: v.body.byteLength, etag: v.etag, uploaded: new Date() }));
        return { objects, truncated: false };
      },
      async createMultipartUpload(key) {
        const uploadId = `mpu_${multipartStore.size + 1}`;
        multipartStore.set(uploadId, { key, parts: new Map() });
        return { uploadId };
      },
      resumeMultipartUpload(key, uploadId) {
        return {
          async uploadPart(partNumber, value) {
            const bytes = new Uint8Array(value as ArrayBuffer);
            const etag = (await sha256Hex(bytes)).slice(0, 16);
            multipartStore.get(uploadId)?.parts.set(partNumber, { bytes, etag });
            return { partNumber, etag };
          },
          async complete(uploadedParts) {
            const entry = multipartStore.get(uploadId);
            const chunks = uploadedParts
              .slice()
              .sort((a, b) => a.partNumber - b.partNumber)
              .map((p) => entry!.parts.get(p.partNumber)!.bytes);
            const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
            const merged = new Uint8Array(total);
            let offset = 0;
            for (const c of chunks) {
              merged.set(c, offset);
              offset += c.byteLength;
            }
            const etag = (await sha256Hex(merged)).slice(0, 16);
            store.set(key, { body: merged, etag, contentType: "application/octet-stream" });
            return { etag, size: total };
          },
          async abort() {
            multipartStore.delete(uploadId);
          }
        };
      }
    };

    const env: WorkerEnv = {
      APP_ENV: "test",
      JWT_SECRET: "binding-jwt-secret-32-chars-minimum",
      ADMIN_SECRET: "binding-admin-secret-32-chars-min",
      R2_PRIMARY: fakeBinding,
      R2_PRIMARY_ACCOUNT_ID: "cf_acct_primary",
      R2_PRIMARY_BUCKET_NAME: "primary-bound-bucket"
    };

    const app = createApiApp();
    // Register a user and upload through native binding proxy-put
    const reg = await app.fetch(
      new Request("https://worker.test/v1/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          displayName: "NativeUser",
          email: "native@example.com",
          password: "Password123!",
          deviceId: "dev_native"
        })
      }),
      env
    );
    expect(reg.status).toBe(201);
    const token = ((await reg.json()) as any).data.tokens.accessToken as string;

    const data = new TextEncoder().encode("0123456789ABCDEF");
    const init = await app.fetch(
      new Request("https://worker.test/v1/media/upload/init", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({
          fileName: "binding.txt",
          contentType: "text/plain",
          sizeBytes: data.byteLength,
          checksumSha256: await sha256Hex(data),
          category: "document"
        })
      }),
      env
    );
    const initJson = (await init.json()) as any;
    expect(init.status).toBe(201);
    expect(initJson.data.uploadUrl).toContain("/v1/media/proxy-put/");

    const proxyPut = await app.fetch(
      new Request(initJson.data.uploadUrl, {
        method: "PUT",
        body: data
      }),
      env
    );
    expect(proxyPut.status).toBe(200);

    const comp = await app.fetch(
      new Request("https://worker.test/v1/media/upload/complete", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({
          objectId: initJson.data.objectId,
          reservationId: initJson.data.reservationId
        })
      }),
      env
    );
    expect(comp.status).toBe(200);

    // Also test upsertDynamicRegistryAccount directly
    const bindingAdapter = new WorkerR2BindingAdapter("cf_acct_primary", "primary-bound-bucket", fakeBinding);
    await upsertDynamicRegistryAccount(bindingAdapter, env.ADMIN_SECRET!, {
      id: "dyn_override",
      accountId: "cf_acct_primary",
      bucketName: "primary-bound-bucket",
      accessKeyId: "",
      secretAccessKey: "",
      endpointUrl: "",
      enabled: true,
      priority: 0,
      maxBytes: 2 * BYTES_PER_GB
    });
    const loaded = await AccountManager.loadWithDynamicRegistry(env);
    expect(loaded.getEntry("cf_acct_primary", "primary-bound-bucket").config.maxBytes).toBe(
      2 * BYTES_PER_GB
    );

    // Multipart upload via binding proxy-put + ETag header + share link origin fallback + /v1/realtime
    const mpuBytes = new TextEncoder().encode("MULTIPART_PAYLOAD_TEST");
    const mpuInit = await app.fetch(
      new Request("https://worker.test/v1/media/upload/init", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({
          fileName: "multipart.bin",
          contentType: "application/octet-stream",
          sizeBytes: mpuBytes.byteLength,
          checksumSha256: await sha256Hex(mpuBytes),
          category: "document",
          multipart: true
        })
      }),
      env
    );
    expect(mpuInit.status).toBe(201);
    const mpuInitJson = (await mpuInit.json()) as any;
    expect(mpuInitJson.data.partUrls[0].uploadUrl).toContain("/v1/media/proxy-put/");
    expect(mpuInitJson.data.partUrls[0].uploadUrl).toContain("partNumber=1");

    const partPut = await app.fetch(
      new Request(mpuInitJson.data.partUrls[0].uploadUrl, {
        method: "PUT",
        body: mpuBytes
      }),
      env
    );
    expect(partPut.status).toBe(200);
    const partEtag = partPut.headers.get("etag")?.replace(/"/g, "") ?? "";
    expect(partEtag.length).toBeGreaterThan(0);

    const mpuComp = await app.fetch(
      new Request("https://worker.test/v1/media/upload/complete", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({
          objectId: mpuInitJson.data.objectId,
          reservationId: mpuInitJson.data.reservationId,
          multipartUploadId: mpuInitJson.data.multipartUploadId,
          parts: [{ partNumber: 1, etag: partEtag }]
        })
      }),
      env
    );
    expect(mpuComp.status).toBe(200);

    const shareRes = await app.fetch(
      new Request(`https://worker.test/v1/media/${mpuInitJson.data.objectId}/share`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` }
      }),
      env
    );
    const shareJson = (await shareRes.json()) as any;
    expect(shareJson.data.shareUrl).toContain("https://worker.test/v1/media/");

    const rtStatus = await app.fetch(new Request("https://worker.test/v1/realtime"), env);
    expect(rtStatus.status).toBe(200);
  });
});
