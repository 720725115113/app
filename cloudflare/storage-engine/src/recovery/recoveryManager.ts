import {
  generateId,
  type AuditEventRecord,
  type ReservationRecordData,
  type StorageObjectMetadataData
} from "@superapp/contracts";
import { AccountManager } from "../accounts/accountManager.js";
import { BucketManager } from "../buckets/bucketManager.js";
import { ObjectManager } from "../objects/objectManager.js";
import { ReservationManager } from "../reservations/reservationManager.js";

export interface ReconciliationReport {
  accountId: string;
  bucketName: string;
  recordedUsedBytes: number;
  actualBinaryBytes: number;
  actualObjectCount: number;
  orphanKeys: string[];
  releasedExpiredReservations: number;
}

export class RecoveryManager {
  constructor(
    private readonly accountManager: AccountManager,
    private readonly bucketManager: BucketManager,
    private readonly objectManager: ObjectManager,
    private readonly reservationManager: ReservationManager
  ) {}

  async writeAuditEvent(params: {
    actorId: string;
    action: string;
    targetKey: string;
    accountId: string;
    bucketName: string;
    details: Record<string, unknown>;
  }): Promise<void> {
    const eventId = generateId("aud");
    const day = new Date().toISOString().slice(0, 10);
    const key = ObjectManager.buildKey("operations", "audit", day, `${eventId}.json`);
    const record: AuditEventRecord = {
      eventId,
      actorId: params.actorId,
      action: params.action,
      targetKey: params.targetKey,
      accountId: params.accountId,
      bucketName: params.bucketName,
      details: params.details,
      createdAt: new Date().toISOString()
    };
    await this.objectManager.putJson(key, eventId, record);
  }

  async recoverExpiredReservations(now: Date = new Date()): Promise<number> {
    const client = this.objectManager.getControlClient();
    const prefix = ObjectManager.buildKey("operations", "reservations");
    let token: string | undefined;
    let released = 0;

    do {
      const page = await client.listObjects(prefix, token, 500);
      for (const obj of page.objects) {
        const loaded = await this.objectManager.getJson<ReservationRecordData>(obj.key);
        if (!loaded) continue;
        const res = loaded.envelope.data;
        if (res.status === "RESERVED" && new Date(res.expiresAt).getTime() <= now.getTime()) {
          await this.reservationManager.releaseReservation(res.reservationId, "EXPIRED");
          released += 1;
        }
      }
      token = page.nextContinuationToken ?? undefined;
    } while (token);

    return released;
  }

  /**
   * Reconciles a bucket's actual binary objects against media metadata records,
   * detects orphan binaries without ACTIVE/TRASHED metadata, and updates manifest counters.
   */
  async reconcileBucket(
    accountId: string,
    bucketName: string,
    deleteOrphans = false
  ): Promise<ReconciliationReport> {
    const releasedExpiredReservations = await this.recoverExpiredReservations();
    const entry = this.accountManager.getEntry(accountId, bucketName);
    const controlClient = this.objectManager.getControlClient();

    // Collect known active/trashed object keys belonging to this bucket
    const knownKeys = new Set<string>();
    const metaPrefix = ObjectManager.buildKey("media", "metadata");
    let metaToken: string | undefined;
    do {
      const metaPage = await controlClient.listObjects(metaPrefix, metaToken, 500);
      for (const obj of metaPage.objects) {
        const loaded = await this.objectManager.getJson<StorageObjectMetadataData>(obj.key);
        if (!loaded) continue;
        const d = loaded.envelope.data;
        if (
          d.accountId === accountId &&
          d.bucketName === bucketName &&
          (d.state === "ACTIVE" || d.state === "TRASHED")
        ) {
          knownKeys.add(d.objectKey);
        }
      }
      metaToken = metaPage.nextContinuationToken ?? undefined;
    } while (metaToken);

    const mediaPrefix = ObjectManager.buildKey("media");
    let token: string | undefined;
    let actualBytes = 0;
    let actualObjectCount = 0;
    const orphanKeys: string[] = [];

    do {
      const page = await entry.client.listObjects(mediaPrefix, token, 500);
      for (const item of page.objects) {
        if (item.key.startsWith(`${metaPrefix}/`)) continue;
        if (!knownKeys.has(item.key)) {
          orphanKeys.push(item.key);
          if (deleteOrphans) {
            await entry.client.deleteObject(item.key);
            continue;
          }
        }
        actualBytes += item.sizeBytes;
        actualObjectCount += 1;
      }
      token = page.nextContinuationToken ?? undefined;
    } while (token);

    const currentManifest = await this.bucketManager.loadOrInitManifest(entry);
    const recordedUsedBytes = currentManifest.envelope.data.usedBytes;

    await this.bucketManager.updateManifestCas(accountId, bucketName, (cur) => {
      const isFull = actualBytes + cur.reservedBytes >= cur.maxBytes;
      return {
        ...cur,
        usedBytes: actualBytes,
        objectCount: actualObjectCount,
        lastReconciledAt: new Date().toISOString(),
        health: isFull ? "FULL" : "HEALTHY"
      };
    });

    return {
      accountId,
      bucketName,
      recordedUsedBytes,
      actualBinaryBytes: actualBytes,
      actualObjectCount,
      orphanKeys,
      releasedExpiredReservations
    };
  }

  async createBackupSnapshot(
    targetAccountId: string,
    targetBucketName: string,
    snapshotId = generateId("snap")
  ): Promise<{ snapshotId: string; objectCount: number }> {
    const sourceClient = this.objectManager.getControlClient();
    const targetClient = this.accountManager.getClient(targetAccountId, targetBucketName);
    const prefixes = ["app/identity/", "app/system/", "app/messaging/", "app/media/metadata/"];
    let copied = 0;

    for (const prefix of prefixes) {
      let token: string | undefined;
      do {
        const page = await sourceClient.listObjects(prefix, token, 500);
        for (const item of page.objects) {
          const obj = await sourceClient.getObject(item.key);
          if (!obj) continue;
          const backupKey = ObjectManager.buildKey("backups", "snapshots", snapshotId, item.key);
          await targetClient.putObject(backupKey, obj.body, {
            contentType: obj.contentType
          });
          copied += 1;
        }
        token = page.nextContinuationToken ?? undefined;
      } while (token);
    }

    return { snapshotId, objectCount: copied };
  }

  async restoreBackupSnapshot(
    sourceAccountId: string,
    sourceBucketName: string,
    snapshotId: string
  ): Promise<{ restoredCount: number }> {
    const backupClient = this.accountManager.getClient(sourceAccountId, sourceBucketName);
    const controlClient = this.objectManager.getControlClient();
    const prefix = ObjectManager.buildKey("backups", "snapshots", snapshotId) + "/";
    let token: string | undefined;
    let restoredCount = 0;

    do {
      const page = await backupClient.listObjects(prefix, token, 500);
      for (const item of page.objects) {
        const obj = await backupClient.getObject(item.key);
        if (!obj) continue;
        const originalKey = item.key.slice(prefix.length);
        await controlClient.putObject(originalKey, obj.body, {
          contentType: obj.contentType
        });
        restoredCount += 1;
      }
      token = page.nextContinuationToken ?? undefined;
    } while (token);

    return { restoredCount };
  }
}
