import { AccountManager, createStorageEngine } from "@superapp/storage-engine";

async function main() {
  const deleteOrphans = process.argv.includes("--delete-orphans");
  const accountManager = AccountManager.fromEnv(process.env);
  const engine = createStorageEngine(accountManager);

  for (const entry of accountManager.getEnabled()) {
    const report = await engine.recoveryManager.reconcileBucket(
      entry.config.accountId,
      entry.config.bucketName,
      deleteOrphans
    );
    console.log(JSON.stringify(report, null, 2));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
