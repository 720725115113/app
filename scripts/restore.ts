import { AccountManager, createStorageEngine } from "@superapp/storage-engine";

async function main() {
  const sourceAccountId = process.env.BACKUP_ACCOUNT_ID;
  const sourceBucketName = process.env.BACKUP_BUCKET_NAME;
  const snapshotId = process.argv[2];
  if (!sourceAccountId || !sourceBucketName || !snapshotId) {
    throw new Error("Usage: tsx scripts/restore.ts <snapshotId> (with BACKUP_ACCOUNT_ID & BACKUP_BUCKET_NAME)");
  }
  const engine = createStorageEngine(AccountManager.fromEnv(process.env));
  const result = await engine.recoveryManager.restoreBackupSnapshot(
    sourceAccountId,
    sourceBucketName,
    snapshotId
  );
  console.log("Restore complete:", result);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
