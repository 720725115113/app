# R2 Multi-Account Storage & JSON Data Engine

## Logical 9 GB Per-Bucket Quota & Overflow Routing
- Each connected R2 account bucket (`R2_1_* ... R2_N_*`) has an application-enforced logical limit (`MAX_BUCKET_GB=9`, i.e., `9 * 1024^3` bytes) stored in `system/buckets/{accountId}_{bucketName}.json`.
- `StorageRouter` distributes uploads across **all eligible healthy buckets** based on health, optional category preference, priority, and `maxBytes - usedBytes - reservedBytes`.

## Saga Upload & Consistency Protocol
1. `POST /v1/media/upload/init` validates user quota, checks idempotency key, selects bucket, atomically reserves bytes via ETag `If-Match` on the bucket manifest, writes `PENDING` metadata, and issues short-lived SigV4 presigned PUT or multipart upload URLs.
2. Android uploads bytes directly to the assigned R2 bucket and calls `POST /v1/media/upload/complete`.
3. Worker verifies object existence and exact byte length via `HeadObject`, commits the reservation, marks metadata `ACTIVE`, appends to `indexes/media/by-owner/{userId}/{shard}.json`, and logs an audit event.
4. Scheduled Cron (`recoverExpiredReservations`) and `scripts/reconcile-storage.ts` recover abandoned uploads and detect orphan objects.
