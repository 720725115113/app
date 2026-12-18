import { describe, expect, it } from "vitest";
import { sha256Hex, type R2AccountConfig } from "@superapp/contracts";
import {
  AccountManager,
  BYTES_PER_GB,
  createStorageEngine,
  InMemoryR2Adapter,
  QuotaExceededError
} from "../index.js";

function createTestHarness(bucketCount = 3, maxBytes = 9 * BYTES_PER_GB) {
  const adapters: InMemoryR2Adapter[] = [];
  const entries = Array.from({ length: bucketCount }, (_, idx) => {
    const accountId = `acct_${idx + 1}`;
    const bucketName = `bucket_${idx + 1}`;
    const client = new InMemoryR2Adapter(accountId, bucketName);
    adapters.push(client);
    const config: R2AccountConfig = {
      id: `r2_${idx + 1}`,
      accountId,
      bucketName,
      accessKeyId: `ak_${idx + 1}`,
      secretAccessKey: `sk_${idx + 1}`,
      endpointUrl: `https://${accountId}.r2.cloudflarestorage.com`,
      enabled: true,
      priority: idx + 1,
      maxBytes
    };
    return { config, client };
  });

  const accountManager = new AccountManager(entries);
  const engine = createStorageEngine(accountManager);
  return { engine, adapters, accountManager };
}

describe("Multi-Account R2 Storage Engine", () => {
  it("selects first healthy bucket and completes single-part upload", async () => {
    const { engine, adapters } = createTestHarness(2);
    const payload = new TextEncoder().encode("hello super app");
    const checksum = await sha256Hex(payload);

    const init = await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "hello.txt",
        contentType: "text/plain",
        sizeBytes: payload.byteLength,
        checksumSha256: checksum,
        category: "document"
      },
      0,
      10 * BYTES_PER_GB
    );

    expect(init.accountId).toBe("acct_1");
    expect(init.bucketName).toBe("bucket_1");

    await adapters[0]!.putObject(init.objectKey, payload, { contentType: "text/plain" });
    const meta = await engine.uploadManager.completeUpload("usr_1", {
      objectId: init.objectId,
      reservationId: init.reservationId
    });

    expect(meta.state).toBe("ACTIVE");
    const overview = await engine.manifestManager.getClusterStorageOverview();
    expect(overview.buckets[0]!.usedBytes).toBe(payload.byteLength);
    expect(overview.buckets[0]!.reservedBytes).toBe(0);
  });

  it("enforces 9 GB logical bucket limit and overflows to next eligible bucket", async () => {
    const { engine } = createTestHarness(3, 9 * BYTES_PER_GB);
    const checksum = await sha256Hex("placeholder");
    const eightGb = 8 * BYTES_PER_GB;
    const twoGb = 2 * BYTES_PER_GB;

    const first = await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "large1.mp4",
        contentType: "video/mp4",
        sizeBytes: eightGb,
        checksumSha256: checksum,
        category: "video"
      },
      0,
      50 * BYTES_PER_GB
    );
    expect(first.accountId).toBe("acct_1");

    // 8 GB reserved in bucket 1 -> only 1 GB left -> 2 GB upload must route to bucket 2
    const second = await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "large2.mp4",
        contentType: "video/mp4",
        sizeBytes: twoGb,
        checksumSha256: checksum,
        category: "video"
      },
      eightGb,
      50 * BYTES_PER_GB
    );
    expect(second.accountId).toBe("acct_2");
  });

  it("rejects upload safely when all buckets are full", async () => {
    const { engine } = createTestHarness(2, 1000);
    const checksum = await sha256Hex("x");

    await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "a.bin",
        contentType: "application/octet-stream",
        sizeBytes: 900,
        checksumSha256: checksum,
        category: "document"
      },
      0,
      10000
    );

    await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "b.bin",
        contentType: "application/octet-stream",
        sizeBytes: 900,
        checksumSha256: checksum,
        category: "document"
      },
      900,
      10000
    );

    await expect(
      engine.uploadManager.initUpload(
        "usr_1",
        {
          fileName: "c.bin",
          contentType: "application/octet-stream",
          sizeBytes: 200,
          checksumSha256: checksum,
          category: "document"
        },
        1800,
        10000
      )
    ).rejects.toThrow(QuotaExceededError);
  });

  it("skips unavailable bucket and routes to healthy bucket", async () => {
    const { engine, adapters } = createTestHarness(3, 10000);
    // Bucket 1 holds control plane; simulate bucket 2 outage while bucket 1 is nearly full
    const checksum = await sha256Hex("x");

    await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "fill1.bin",
        contentType: "application/octet-stream",
        sizeBytes: 9500,
        checksumSha256: checksum,
        category: "document"
      },
      0,
      100000
    );

    adapters[1]!.simulateUnavailable = true;

    const routed = await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "failover.bin",
        contentType: "application/octet-stream",
        sizeBytes: 1000,
        checksumSha256: checksum,
        category: "document"
      },
      9500,
      100000
    );
    expect(routed.accountId).toBe("acct_3");
  });

  it("honors idempotency keys without reserving duplicate capacity", async () => {
    const { engine } = createTestHarness(1, 10000);
    const checksum = await sha256Hex("idem");

    const a = await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "doc.pdf",
        contentType: "application/pdf",
        sizeBytes: 1000,
        checksumSha256: checksum,
        category: "document",
        idempotencyKey: "client-key-12345"
      },
      0,
      50000
    );

    const b = await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "doc.pdf",
        contentType: "application/pdf",
        sizeBytes: 1000,
        checksumSha256: checksum,
        category: "document",
        idempotencyKey: "client-key-12345"
      },
      0,
      50000
    );

    expect(b.reservationId).toBe(a.reservationId);
    const overview = await engine.manifestManager.getClusterStorageOverview();
    expect(overview.totalReservedBytes).toBe(1000);
  });

  it("releases reservation on size mismatch and supports trash/restore/delete + reconciliation", async () => {
    const { engine, adapters } = createTestHarness(2, 10000);
    const payload = new TextEncoder().encode("1234567890");
    const checksum = await sha256Hex(payload);

    // 1. Mismatch test
    const badInit = await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "bad.bin",
        contentType: "application/octet-stream",
        sizeBytes: 50,
        checksumSha256: checksum,
        category: "document"
      },
      0,
      50000
    );
    await adapters[0]!.putObject(badInit.objectKey, payload);
    await expect(
      engine.uploadManager.completeUpload("usr_1", {
        objectId: badInit.objectId,
        reservationId: badInit.reservationId
      })
    ).rejects.toThrow(/size mismatch/i);

    const afterMismatch = await engine.manifestManager.getClusterStorageOverview();
    expect(afterMismatch.totalReservedBytes).toBe(0);

    // 2. Successful upload + soft delete + restore + permanent delete
    const goodInit = await engine.uploadManager.initUpload(
      "usr_1",
      {
        fileName: "good.bin",
        contentType: "application/octet-stream",
        sizeBytes: payload.byteLength,
        checksumSha256: checksum,
        category: "document"
      },
      0,
      50000
    );
    await adapters[0]!.putObject(goodInit.objectKey, payload);
    await engine.uploadManager.completeUpload("usr_1", {
      objectId: goodInit.objectId,
      reservationId: goodInit.reservationId
    });

    const trashed = await engine.uploadManager.softDeleteObject("usr_1", goodInit.objectId);
    expect(trashed.state).toBe("TRASHED");

    const restored = await engine.uploadManager.restoreObject("usr_1", goodInit.objectId);
    expect(restored.state).toBe("ACTIVE");

    await engine.uploadManager.permanentDeleteObject("usr_1", goodInit.objectId);
    const report = await engine.recoveryManager.reconcileBucket("acct_1", "bucket_1", true);
    expect(report.actualBinaryBytes).toBe(0);
    expect(report.actualObjectCount).toBe(0);
  });

  it("paginates sharded indexes with cursors", async () => {
    const { engine } = createTestHarness(1, 100000);
    for (let i = 1; i <= 7; i++) {
      await engine.indexManager.appendToShardedIndex(
        "posts/by-user/usr_1",
        {
          id: `post_${i}`,
          key: `app/community/posts/post_${i}.json`,
          createdAt: new Date(1700000000000 + i * 1000).toISOString()
        },
        3
      );
    }

    const page1 = await engine.indexManager.paginateIndex("posts/by-user/usr_1", 4, null, true);
    expect(page1.items.map((x) => x.id)).toEqual(["post_7", "post_6", "post_5", "post_4"]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await engine.indexManager.paginateIndex(
      "posts/by-user/usr_1",
      4,
      page1.nextCursor,
      true
    );
    expect(page2.items.map((x) => x.id)).toEqual(["post_3", "post_2", "post_1"]);
    expect(page2.hasMore).toBe(false);
  });
});
