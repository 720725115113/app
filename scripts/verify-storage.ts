import { AccountManager, createStorageEngine } from "@superapp/storage-engine";

async function main() {
  const accountManager = AccountManager.fromEnv(process.env);
  const engine = createStorageEngine(accountManager);
  for (const entry of accountManager.getAll()) {
    const status = await engine.bucketManager.checkBucketHealth(entry);
    console.log(`${entry.config.accountId}/${entry.config.bucketName}: ${status}`);
  }
  const overview = await engine.manifestManager.getClusterStorageOverview();
  console.log(JSON.stringify(overview, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
