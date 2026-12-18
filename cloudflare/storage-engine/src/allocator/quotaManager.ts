import type { BucketManifestData } from "@superapp/contracts";

export class QuotaExceededError extends Error {
  readonly code = "QUOTA_EXCEEDED";
  constructor(message: string) {
    super(message);
    this.name = "QuotaExceededError";
  }
}

export class QuotaManager {
  availableBytes(manifest: BucketManifestData): number {
    return Math.max(0, manifest.maxBytes - manifest.usedBytes - manifest.reservedBytes);
  }

  hasBucketCapacity(manifest: BucketManifestData, requestedBytes: number): boolean {
    if (requestedBytes <= 0) return false;
    return this.availableBytes(manifest) >= requestedBytes;
  }

  assertUserQuota(
    userUsedBytes: number,
    userQuotaBytes: number,
    requestedBytes: number
  ): void {
    if (userUsedBytes + requestedBytes > userQuotaBytes) {
      throw new QuotaExceededError(
        `User storage quota exceeded: used=${userUsedBytes}, requested=${requestedBytes}, quota=${userQuotaBytes}`
      );
    }
  }
}
