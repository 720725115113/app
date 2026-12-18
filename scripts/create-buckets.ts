import { AccountManager, createStorageEngine } from "@superapp/storage-engine";

async function main() {
  const accountManager = AccountManager.fromEnv(process.env);
  const engine = createStorageEngine(accountManager);
  const manifests = await engine.bucketManager.loadAllManifests();
  for (const m of manifests) {
    console.log(
      `Initialized manifest: ${m.envelope.data.accountId}/${m.envelope.data.bucketName} (${m.envelope.data.health})`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
