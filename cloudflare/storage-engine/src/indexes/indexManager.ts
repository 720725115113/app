import {
  decodeCursor,
  encodeCursor,
  type PaginatedResult
} from "@superapp/contracts";
import { StoragePreconditionError } from "../buckets/s3Adapter.js";
import { ManifestManager } from "../manifests/manifestManager.js";
import { ObjectManager } from "../objects/objectManager.js";

export interface IndexEntry {
  id: string;
  key: string;
  createdAt: string;
  meta?: Record<string, unknown>;
}

export interface IndexShardData {
  indexName: string;
  shard: number;
  items: IndexEntry[];
}

const DEFAULT_SHARD_LIMIT = 200;

export class IndexManager {
  constructor(
    private readonly objectManager: ObjectManager,
    private readonly manifestManager: ManifestManager
  ) {}

  static emailIndexKey(emailHash: string): string {
    return ObjectManager.buildKey("identity", "email-index", `${emailHash}.json`);
  }

  static phoneIndexKey(phoneHash: string): string {
    return ObjectManager.buildKey("identity", "phone-index", `${phoneHash}.json`);
  }

  static shardKey(prefix: string, shard: number): string {
    const padded = String(shard).padStart(6, "0");
    return `indexes/${prefix}/${padded}.json`;
  }

  /**
   * Appends an item to a bounded, sharded index with CAS retry and updates its manifest.
   */
  async appendToShardedIndex(
    indexPrefix: string,
    entry: IndexEntry,
    shardItemLimit = DEFAULT_SHARD_LIMIT
  ): Promise<void> {
    const manifest = await this.manifestManager.getOrCreateIndexManifest(
      indexPrefix,
      shardItemLimit
    );
    let targetShard = manifest.currentShard;

    for (let attempt = 0; attempt < 8; attempt++) {
      const shardKey = IndexManager.shardKey(indexPrefix, targetShard);
      const existing = await this.objectManager.getJson<IndexShardData>(shardKey);

      if (!existing) {
        const shardData: IndexShardData = {
          indexName: indexPrefix,
          shard: targetShard,
          items: [entry]
        };
        try {
          await this.objectManager.putJson(shardKey, `${indexPrefix}:${targetShard}`, shardData, {
            ifNoneMatch: "*"
          });
          await this.manifestManager.recordShardUpdate(
            indexPrefix,
            targetShard,
            shardKey,
            1,
            shardItemLimit
          );
          return;
        } catch (err) {
          if (err instanceof StoragePreconditionError) continue;
          throw err;
        }
      }

      if (existing.envelope.data.items.some((item) => item.id === entry.id)) {
        return; // Idempotent append
      }

      if (existing.envelope.data.items.length >= shardItemLimit) {
        targetShard += 1;
        continue;
      }

      const updated = await this.objectManager.updateJsonCas<IndexShardData>(shardKey, (cur) => {
        if (cur.items.some((item) => item.id === entry.id)) {
          return cur;
        }
        return {
          ...cur,
          items: [...cur.items, entry]
        };
      });

      if (updated) {
        await this.manifestManager.recordShardUpdate(
          indexPrefix,
          targetShard,
          shardKey,
          updated.envelope.data.items.length,
          shardItemLimit
        );
        return;
      }
    }

    throw new Error(`Failed to append entry ${entry.id} to sharded index ${indexPrefix}`);
  }

  async removeFromShardedIndex(indexPrefix: string, entryId: string): Promise<void> {
    const manifest = await this.manifestManager.getOrCreateIndexManifest(indexPrefix);
    for (const shardMeta of manifest.shards) {
      const shardObj = await this.objectManager.getJson<IndexShardData>(shardMeta.key);
      if (!shardObj) continue;
      if (!shardObj.envelope.data.items.some((i) => i.id === entryId)) continue;

      const updated = await this.objectManager.updateJsonCas<IndexShardData>(
        shardMeta.key,
        (cur) => ({
          ...cur,
          items: cur.items.filter((i) => i.id !== entryId)
        })
      );
      if (updated) {
        await this.manifestManager.recordShardUpdate(
          indexPrefix,
          shardMeta.shard,
          shardMeta.key,
          updated.envelope.data.items.length
        );
      }
      return;
    }
  }

  async paginateIndex(
    indexPrefix: string,
    limit = 20,
    cursor?: string | null,
    newestFirst = true
  ): Promise<PaginatedResult<IndexEntry>> {
    const manifest = await this.manifestManager.getOrCreateIndexManifest(indexPrefix);
    if (manifest.shards.length === 0) {
      return { items: [], nextCursor: null, hasMore: false };
    }

    const orderedShards = newestFirst
      ? [...manifest.shards].sort((a, b) => b.shard - a.shard)
      : [...manifest.shards].sort((a, b) => a.shard - b.shard);

    const decoded = cursor ? decodeCursor(cursor) : null;
    let startShardIdx = 0;
    let offsetInShard = 0;

    if (decoded) {
      const found = orderedShards.findIndex((s) => s.shard === decoded.shard);
      if (found >= 0) {
        startShardIdx = found;
        offsetInShard = decoded.offset;
      }
    }

    const collected: IndexEntry[] = [];
    let nextCursor: string | null = null;
    let hasMore = false;

    for (let i = startShardIdx; i < orderedShards.length; i++) {
      const shardMeta = orderedShards[i]!;
      const shardData = await this.objectManager.getJson<IndexShardData>(shardMeta.key);
      const rawItems = shardData?.envelope.data.items ?? [];
      const items = newestFirst ? [...rawItems].reverse() : rawItems;

      const start = i === startShardIdx ? offsetInShard : 0;
      for (let j = start; j < items.length; j++) {
        if (collected.length < limit) {
          collected.push(items[j]!);
        } else {
          hasMore = true;
          nextCursor = encodeCursor({
            shard: shardMeta.shard,
            offset: j,
            lastId: collected[collected.length - 1]?.id
          });
          return { items: collected, nextCursor, hasMore };
        }
      }
    }

    return { items: collected, nextCursor: null, hasMore: false };
  }
}
