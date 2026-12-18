import { AccountManager, createStorageEngine } from "@superapp/storage-engine";

async function main() {
  const targetAccountId = process.env.BACKUP_ACCOUNT_ID;
  const targetBucketName = process.env.BACKUP_BUCKET_NAME;
  if (!targetAccountId || !targetBucketName) {
    throw new Error("Set BACKUP_ACCOUNT_ID and BACKUP_BUCKET_NAME");
  }
  const engine = createStorageEngine(AccountManager.fromEnv(process.env));
  const result = await engine.recoveryManager.createBackupSnapshot(
    targetAccountId,
    targetBucketName
  );
  console.log("Backup complete:", result);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
