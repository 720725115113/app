export * from "./accounts/accountManager.js";
export * from "./accounts/dynamicRegistry.js";
export * from "./buckets/s3Adapter.js";
export * from "./buckets/sigv4.js";
export * from "./buckets/r2S3Client.js";
export * from "./buckets/workerR2BindingAdapter.js";
export * from "./buckets/inMemoryR2Adapter.js";
export * from "./buckets/bucketManager.js";
export * from "./allocator/quotaManager.js";
export * from "./allocator/storageRouter.js";
export * from "./objects/objectManager.js";
export * from "./reservations/reservationManager.js";
export * from "./manifests/manifestManager.js";
export * from "./indexes/indexManager.js";
export * from "./uploads/uploadManager.js";
export * from "./recovery/recoveryManager.js";

import { AccountManager } from "./accounts/accountManager.js";
import { QuotaManager } from "./allocator/quotaManager.js";
import { StorageRouter } from "./allocator/storageRouter.js";
import { BucketManager } from "./buckets/bucketManager.js";
import { IndexManager } from "./indexes/indexManager.js";
import { ManifestManager } from "./manifests/manifestManager.js";
import { ObjectManager } from "./objects/objectManager.js";
import { RecoveryManager } from "./recovery/recoveryManager.js";
import { ReservationManager } from "./reservations/reservationManager.js";
import { UploadManager } from "./uploads/uploadManager.js";

export interface StorageEngine {
  accountManager: AccountManager;
  bucketManager: BucketManager;
  quotaManager: QuotaManager;
  storageRouter: StorageRouter;
  objectManager: ObjectManager;
  manifestManager: ManifestManager;
  indexManager: IndexManager;
  reservationManager: ReservationManager;
  recoveryManager: RecoveryManager;
  uploadManager: UploadManager;
}

export function createStorageEngine(accountManager: AccountManager): StorageEngine {
  const bucketManager = new BucketManager(accountManager);
  const quotaManager = new QuotaManager();
  const storageRouter = new StorageRouter(bucketManager, quotaManager);
  const objectManager = new ObjectManager(accountManager);
  const manifestManager = new ManifestManager(bucketManager, objectManager);
  const indexManager = new IndexManager(objectManager, manifestManager);
  const reservationManager = new ReservationManager(bucketManager, objectManager, quotaManager);
  const recoveryManager = new RecoveryManager(
    accountManager,
    bucketManager,
    objectManager,
    reservationManager
  );
  const uploadManager = new UploadManager(
    accountManager,
    bucketManager,
    storageRouter,
    reservationManager,
    objectManager,
    indexManager,
    recoveryManager,
    quotaManager
  );

  return {
    accountManager,
    bucketManager,
    quotaManager,
    storageRouter,
    objectManager,
    manifestManager,
    indexManager,
    reservationManager,
    recoveryManager,
    uploadManager
  };
}
