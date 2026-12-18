import type { MediaCategory, R2AccountConfig } from "@superapp/contracts";
import type { R2BucketClient } from "../buckets/s3Adapter.js";
import { R2S3Client } from "../buckets/r2S3Client.js";

export const DEFAULT_BUCKET_LIMIT_GB = 9;
export const BYTES_PER_GB = 1024 * 1024 * 1024;

export interface AccountClientEntry {
  config: R2AccountConfig;
  client: R2BucketClient;
}

/**
 * Parses R2_1_*, R2_2_*, ... R2_N_* secrets from Cloudflare Worker environment bindings
 * without ever exposing secret access keys outside the storage engine.
 */
export function loadR2ConfigsFromEnv(env: Record<string, unknown>): R2AccountConfig[] {
  const maxGb = Number(env.MAX_BUCKET_GB ?? DEFAULT_BUCKET_LIMIT_GB);
  const defaultMaxBytes = (Number.isFinite(maxGb) && maxGb > 0 ? maxGb : DEFAULT_BUCKET_LIMIT_GB) * BYTES_PER_GB;

  const configs: R2AccountConfig[] = [];
  for (let i = 1; i <= 64; i++) {
    const accountId = env[`R2_${i}_ACCOUNT_ID`];
    const bucketName = env[`R2_${i}_BUCKET_NAME`];
    const accessKeyId = env[`R2_${i}_ACCESS_KEY_ID`];
    const secretAccessKey = env[`R2_${i}_SECRET_ACCESS_KEY`];

    if (
      typeof accountId !== "string" ||
      typeof bucketName !== "string" ||
      typeof accessKeyId !== "string" ||
      typeof secretAccessKey !== "string" ||
      !accountId ||
      !bucketName ||
      !accessKeyId ||
      !secretAccessKey
    ) {
      continue;
    }

    const endpointRaw = env[`R2_${i}_ENDPOINT`];
    const endpointUrl =
      typeof endpointRaw === "string" && endpointRaw.length > 0
        ? endpointRaw
        : `https://${accountId}.r2.cloudflarestorage.com`;

    const enabledRaw = env[`R2_${i}_ENABLED`];
    const enabled = enabledRaw === undefined ? true : String(enabledRaw).toLowerCase() !== "false";

    const priorityRaw = Number(env[`R2_${i}_PRIORITY`] ?? i);
    const priority = Number.isFinite(priorityRaw) ? priorityRaw : i;

    const maxGbOverride = Number(env[`R2_${i}_MAX_GB`] ?? maxGb);
    const maxBytes =
      Number.isFinite(maxGbOverride) && maxGbOverride > 0
        ? maxGbOverride * BYTES_PER_GB
        : defaultMaxBytes;

    const preferredRaw = env[`R2_${i}_PREFERRED_CATEGORIES`];
    const preferredCategories =
      typeof preferredRaw === "string" && preferredRaw.trim().length > 0
        ? (preferredRaw.split(",").map((s) => s.trim()) as MediaCategory[])
        : undefined;

    configs.push({
      id: `r2_${i}`,
      accountId,
      bucketName,
      accessKeyId,
      secretAccessKey,
      endpointUrl,
      region: "auto",
      enabled,
      priority,
      maxBytes,
      preferredCategories
    });
  }

  return configs.sort((a, b) => a.priority - b.priority);
}

export class AccountManager {
  private readonly accounts = new Map<string, AccountClientEntry>();
  private readonly orderedKeys: string[] = [];

  constructor(entries: AccountClientEntry[]) {
    const sorted = [...entries].sort((a, b) => a.config.priority - b.config.priority);
    for (const entry of sorted) {
      const compositeKey = AccountManager.bucketKey(entry.config.accountId, entry.config.bucketName);
      this.accounts.set(compositeKey, entry);
      this.orderedKeys.push(compositeKey);
    }
  }

  static fromConfigs(configs: R2AccountConfig[]): AccountManager {
    return new AccountManager(
      configs.map((config) => ({
        config,
        client: new R2S3Client(config)
      }))
    );
  }

  static fromEnv(env: Record<string, unknown>): AccountManager {
    return AccountManager.fromConfigs(loadR2ConfigsFromEnv(env));
  }

  static bucketKey(accountId: string, bucketName: string): string {
    return `${accountId}:${bucketName}`;
  }

  getAll(): AccountClientEntry[] {
    return this.orderedKeys
      .map((k) => this.accounts.get(k))
      .filter((e): e is AccountClientEntry => Boolean(e));
  }

  getEnabled(): AccountClientEntry[] {
    return this.getAll().filter((e) => e.config.enabled);
  }

  getEntry(accountId: string, bucketName: string): AccountClientEntry {
    const entry = this.accounts.get(AccountManager.bucketKey(accountId, bucketName));
    if (!entry) {
      throw new Error(`Unknown R2 account/bucket: ${accountId}/${bucketName}`);
    }
    return entry;
  }

  getClient(accountId: string, bucketName: string): R2BucketClient {
    return this.getEntry(accountId, bucketName).client;
  }

  getPrimaryControlEntry(): AccountClientEntry {
    const enabled = this.getEnabled();
    if (enabled.length === 0) {
      throw new Error("No enabled R2 accounts are configured");
    }
    return enabled[0]!;
  }
}
