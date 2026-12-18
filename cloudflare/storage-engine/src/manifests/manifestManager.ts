import type { PublicBucketSummary } from "@superapp/contracts";
import { BucketManager } from "../buckets/bucketManager.js";
import { ObjectManager } from "../objects/objectManager.js";

export interface IndexShardManifestData {
  indexName: string;
  currentShard: number;
  shardItemLimit: number;
  totalItems: number;
  shards: Array<{
    shard: number;
    key: string;
    itemCount: number;
    updatedAt: string;
  }>;
}

export class ManifestManager {
  constructor(
    private readonly bucketManager: BucketManager,
    private readonly objectManager: ObjectManager
  ) {}

  static indexManifestKey(indexName: string): string {
    return ObjectManager.buildKey("system", "manifests", `${indexName}.json`);
  }

  async getOrCreateIndexManifest(
    indexName: string,
    shardItemLimit = 200
  ): Promise<IndexShardManifestData> {
    const key = ManifestManager.indexManifestKey(indexName);
    const existing = await this.objectManager.getJson<IndexShardManifestData>(key);
    if (existing) return existing.envelope.data;

    const initial: IndexShardManifestData = {
      indexName,
      currentShard: 1,
      shardItemLimit,
      totalItems: 0,
      shards: []
    };
    await this.objectManager.putJson(key, indexName, initial);
    return initial;
  }

  async recordShardUpdate(
    indexName: string,
    shard: number,
    shardKey: string,
    itemCount: number,
    shardItemLimit = 200
  ): Promise<IndexShardManifestData> {
    const key = ManifestManager.indexManifestKey(indexName);
    await this.getOrCreateIndexManifest(indexName, shardItemLimit);
    const updated = await this.objectManager.updateJsonCas<IndexShardManifestData>(key, (cur) => {
      const shards = [...cur.shards];
      const idx = shards.findIndex((s) => s.shard === shard);
      const entry = {
        shard,
        key: shardKey,
        itemCount,
        updatedAt: new Date().toISOString()
      };
      if (idx >= 0) {
        shards[idx] = entry;
      } else {
        shards.push(entry);
        shards.sort((a, b) => a.shard - b.shard);
      }
      const totalItems = shards.reduce((acc, s) => acc + s.itemCount, 0);
      const nextShard = itemCount >= cur.shardItemLimit && shard === cur.currentShard
        ? cur.currentShard + 1
        : cur.currentShard;

      return {
        ...cur,
        currentShard: nextShard,
        totalItems,
        shards
      };
    });
    return updated!.envelope.data;
  }

  async getClusterStorageOverview(): Promise<{
    buckets: PublicBucketSummary[];
    totalMaxBytes: number;
    totalUsedBytes: number;
    totalReservedBytes: number;
    totalAvailableBytes: number;
  }> {
    const loaded = await this.bucketManager.loadAllManifests();
    const buckets = loaded.map((m) => this.bucketManager.toPublicSummary(m));
    return {
      buckets,
      totalMaxBytes: buckets.reduce((a, b) => a + (b.enabled ? b.maxBytes : 0), 0),
      totalUsedBytes: buckets.reduce((a, b) => a + b.usedBytes, 0),
      totalReservedBytes: buckets.reduce((a, b) => a + b.reservedBytes, 0),
      totalAvailableBytes: buckets.reduce((a, b) => a + (b.enabled ? b.availableBytes : 0), 0)
    };
  }
}
