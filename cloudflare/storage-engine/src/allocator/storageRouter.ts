import type { MediaCategory } from "@superapp/contracts";
import { BucketManager, type LoadedBucketManifest } from "../buckets/bucketManager.js";
import { QuotaExceededError, QuotaManager } from "./quotaManager.js";

/**
 * StorageRouter distributes objects across ALL eligible healthy buckets
 * rather than hard-locking a bucket to a single media type.
 * Selection considers: enabled state, health, available logical capacity (9 GB default),
 * optional category preference bonus, and configured priority.
 */
export class StorageRouter {
  constructor(
    private readonly bucketManager: BucketManager,
    private readonly quotaManager: QuotaManager = new QuotaManager()
  ) {}

  async selectBucketForUpload(
    sizeBytes: number,
    category: MediaCategory,
    excludeKeys: Set<string> = new Set()
  ): Promise<LoadedBucketManifest> {
    const manifests = await this.bucketManager.loadAllManifests();

    const eligible = manifests.filter((m) => {
      if (!m.entry.config.enabled) return false;
      const key = `${m.entry.config.accountId}:${m.entry.config.bucketName}`;
      if (excludeKeys.has(key)) return false;
      const health = m.envelope.data.health;
      if (health === "UNHEALTHY" || health === "DISABLED" || health === "FULL") {
        return false;
      }
      return this.quotaManager.hasBucketCapacity(m.envelope.data, sizeBytes);
    });

    if (eligible.length === 0) {
      throw new QuotaExceededError(
        `No eligible R2 bucket has ${sizeBytes} bytes of available logical capacity`
      );
    }

    eligible.sort((a, b) => {
      const aHealthy = a.envelope.data.health === "HEALTHY" ? 1 : 0;
      const bHealthy = b.envelope.data.health === "HEALTHY" ? 1 : 0;
      if (aHealthy !== bHealthy) return bHealthy - aHealthy;

      const aPref = a.entry.config.preferredCategories?.includes(category) ? 1 : 0;
      const bPref = b.entry.config.preferredCategories?.includes(category) ? 1 : 0;
      if (aPref !== bPref) return bPref - aPref;

      if (a.entry.config.priority !== b.entry.config.priority) {
        return a.entry.config.priority - b.entry.config.priority;
      }

      const aAvail = this.quotaManager.availableBytes(a.envelope.data);
      const bAvail = this.quotaManager.availableBytes(b.envelope.data);
      return bAvail - aAvail;
    });

    return eligible[0]!;
  }
}
