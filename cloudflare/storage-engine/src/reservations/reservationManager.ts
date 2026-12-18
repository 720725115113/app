import {
  generateId,
  sha256Hex,
  type MediaCategory,
  type ReservationRecordData
} from "@superapp/contracts";
import { BucketManager } from "../buckets/bucketManager.js";
import { StoragePreconditionError } from "../buckets/s3Adapter.js";
import { QuotaExceededError, QuotaManager } from "../allocator/quotaManager.js";
import { ObjectManager } from "../objects/objectManager.js";

export interface IdempotencyRecordData {
  idempotencyKeyHash: string;
  reservationId: string;
  objectId: string;
  createdAt: string;
}

export class ReservationManager {
  constructor(
    private readonly bucketManager: BucketManager,
    private readonly objectManager: ObjectManager,
    private readonly quotaManager: QuotaManager = new QuotaManager()
  ) {}

  static reservationKey(reservationId: string): string {
    return ObjectManager.buildKey("operations", "reservations", `${reservationId}.json`);
  }

  static idempotencyKeyPath(keyHash: string): string {
    return ObjectManager.buildKey("operations", "idempotency", `${keyHash}.json`);
  }

  async lookupIdempotentReservation(idempotencyKey: string): Promise<ReservationRecordData | null> {
    const keyHash = await sha256Hex(idempotencyKey);
    const idemp = await this.objectManager.getJson<IdempotencyRecordData>(
      ReservationManager.idempotencyKeyPath(keyHash)
    );
    if (!idemp) return null;
    const res = await this.objectManager.getJson<ReservationRecordData>(
      ReservationManager.reservationKey(idemp.envelope.data.reservationId)
    );
    return res?.envelope.data ?? null;
  }

  /**
   * Reserves capacity in a specific R2 bucket using CAS on the bucket manifest
   * and writes a reservation ledger entry + idempotency marker.
   */
  async reserveCapacity(params: {
    userId: string;
    accountId: string;
    bucketName: string;
    objectKey: string;
    objectId: string;
    sizeBytes: number;
    category: MediaCategory;
    idempotencyKey: string;
    ttlSeconds?: number;
  }): Promise<ReservationRecordData> {
    const ttlSeconds = params.ttlSeconds ?? 3600;
    const reservationId = generateId("res");
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    await this.bucketManager.updateManifestCas(params.accountId, params.bucketName, (current) => {
      if (!this.quotaManager.hasBucketCapacity(current, params.sizeBytes)) {
        throw new QuotaExceededError(
          `Bucket ${params.accountId}/${params.bucketName} reached capacity during reservation`
        );
      }
      const nextReserved = current.reservedBytes + params.sizeBytes;
      const isNowFull = current.usedBytes + nextReserved >= current.maxBytes;
      return {
        ...current,
        reservedBytes: nextReserved,
        health: isNowFull ? "FULL" : current.health
      };
    });

    const record: ReservationRecordData = {
      reservationId,
      userId: params.userId,
      accountId: params.accountId,
      bucketName: params.bucketName,
      objectKey: params.objectKey,
      bytesReserved: params.sizeBytes,
      category: params.category,
      status: "RESERVED",
      idempotencyKey: params.idempotencyKey,
      expiresAt,
      committedAt: null
    };

    try {
      await this.objectManager.putJson(
        ReservationManager.reservationKey(reservationId),
        reservationId,
        record,
        { ifNoneMatch: "*" }
      );

      const keyHash = await sha256Hex(params.idempotencyKey);
      try {
        await this.objectManager.putJson(
          ReservationManager.idempotencyKeyPath(keyHash),
          keyHash,
          {
            idempotencyKeyHash: keyHash,
            reservationId,
            objectId: params.objectId,
            createdAt: new Date().toISOString()
          } satisfies IdempotencyRecordData,
          { ifNoneMatch: "*" }
        );
      } catch (err) {
        if (!(err instanceof StoragePreconditionError)) {
          throw err;
        }
      }
      return record;
    } catch (err) {
      // Compensate bucket manifest reservation if ledger write fails
      await this.bucketManager.updateManifestCas(params.accountId, params.bucketName, (current) => ({
        ...current,
        reservedBytes: Math.max(0, current.reservedBytes - params.sizeBytes),
        health: current.health === "FULL" ? "HEALTHY" : current.health
      }));
      throw err;
    }
  }

  async commitReservation(
    reservationId: string,
    actualBytes: number
  ): Promise<ReservationRecordData> {
    const key = ReservationManager.reservationKey(reservationId);
    const loaded = await this.objectManager.getJson<ReservationRecordData>(key);
    if (!loaded) {
      throw new Error(`Reservation not found: ${reservationId}`);
    }
    const existing = loaded.envelope.data;
    if (existing.status === "COMMITTED") {
      return existing;
    }
    if (existing.status !== "RESERVED") {
      throw new Error(`Cannot commit reservation in state ${existing.status}`);
    }

    await this.bucketManager.updateManifestCas(existing.accountId, existing.bucketName, (current) => {
      const nextReserved = Math.max(0, current.reservedBytes - existing.bytesReserved);
      const nextUsed = current.usedBytes + actualBytes;
      const isFull = nextUsed + nextReserved >= current.maxBytes;
      return {
        ...current,
        reservedBytes: nextReserved,
        usedBytes: nextUsed,
        objectCount: current.objectCount + 1,
        health: isFull ? "FULL" : "HEALTHY"
      };
    });

    const updated = await this.objectManager.updateJsonCas<ReservationRecordData>(key, (cur) => ({
      ...cur,
      status: "COMMITTED",
      committedAt: new Date().toISOString()
    }));

    return updated!.envelope.data;
  }

  async releaseReservation(
    reservationId: string,
    targetStatus: "RELEASED" | "EXPIRED" = "RELEASED"
  ): Promise<ReservationRecordData | null> {
    const key = ReservationManager.reservationKey(reservationId);
    const loaded = await this.objectManager.getJson<ReservationRecordData>(key);
    if (!loaded) return null;
    const existing = loaded.envelope.data;
    if (existing.status !== "RESERVED") {
      return existing;
    }

    await this.bucketManager.updateManifestCas(existing.accountId, existing.bucketName, (current) => {
      const nextReserved = Math.max(0, current.reservedBytes - existing.bytesReserved);
      const isFull = current.usedBytes + nextReserved >= current.maxBytes;
      return {
        ...current,
        reservedBytes: nextReserved,
        health: isFull ? "FULL" : "HEALTHY"
      };
    });

    const updated = await this.objectManager.updateJsonCas<ReservationRecordData>(key, (cur) => ({
      ...cur,
      status: targetStatus
    }));

    return updated?.envelope.data ?? null;
  }
}
