import { describe, expect, it } from "vitest";
import { sha256Hex, type R2AccountConfig } from "@superapp/contracts";
import {
  AccountManager,
  createStorageEngine,
  InMemoryR2Adapter
} from "@superapp/storage-engine";

describe("Concurrent Storage Allocation Contention", () => {
  it("never over-allocates a bucket under concurrent parallel reservations", async () => {
    const entries = [1, 2].map((n) => {
      const config: R2AccountConfig = {
        id: `r2_${n}`,
        accountId: `acct_${n}`,
        bucketName: `bucket_${n}`,
        accessKeyId: `ak_${n}`,
        secretAccessKey: `sk_${n}`,
        endpointUrl: `https://acct_${n}.r2.cloudflarestorage.com`,
        enabled: true,
        priority: n,
        maxBytes: 1000
      };
      return { config, client: new InMemoryR2Adapter(`acct_${n}`, `bucket_${n}`) };
    });

    const engine = createStorageEngine(new AccountManager(entries));
    const checksum = await sha256Hex("concurrent");

    // Attempt 10 concurrent 300-byte uploads across 2000 bytes total capacity (max 6 succeed)
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        engine.uploadManager.initUpload(
          "usr_load",
          {
            fileName: `file_${i}.bin`,
            contentType: "application/octet-stream",
            sizeBytes: 300,
            checksumSha256: checksum,
            category: "document"
          },
          0,
          100_000
        )
      )
    );

    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    expect(succeeded).toBeLessThanOrEqual(6);

    const overview = await engine.manifestManager.getClusterStorageOverview();
    for (const bucket of overview.buckets) {
      expect(bucket.usedBytes + bucket.reservedBytes).toBeLessThanOrEqual(bucket.maxBytes);
    }
  });
});
