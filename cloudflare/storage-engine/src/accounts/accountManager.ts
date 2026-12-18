import type { MediaCategory, R2AccountConfig } from "@superapp/contracts";
import type { R2BucketClient } from "../buckets/s3Adapter.js";
import { R2S3Client } from "../buckets/r2S3Client.js";
import {
  WorkerR2BindingAdapter,
  type CloudflareR2BucketBinding
} from "../buckets/workerR2BindingAdapter.js";
import { loadDynamicRegistry } from "./dynamicRegistry.js";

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
    const entries: AccountClientEntry[] = loadR2ConfigsFromEnv(env).map((config) => ({
      config,
      client: new R2S3Client(config)
    }));

    // Also support a native Cloudflare Worker R2 bucket binding (`R2_PRIMARY` or `BUCKET`)
    // configured via the Cloudflare Workers Dashboard -> Settings -> Bindings
    const binding = (env.R2_PRIMARY ?? env.BUCKET) as CloudflareR2BucketBinding | undefined;
    if (binding && typeof binding.get === "function" && typeof binding.put === "function") {
      const accountId = String(env.R2_PRIMARY_ACCOUNT_ID ?? "cf_primary");
      const bucketName = String(env.R2_PRIMARY_BUCKET_NAME ?? "r2-primary");
      const maxGb = Number(env.MAX_BUCKET_GB ?? DEFAULT_BUCKET_LIMIT_GB);
      const maxBytes = (Number.isFinite(maxGb) && maxGb > 0 ? maxGb : DEFAULT_BUCKET_LIMIT_GB) * BYTES_PER_GB;
      const key = AccountManager.bucketKey(accountId, bucketName);
      if (!entries.some((e) => AccountManager.bucketKey(e.config.accountId, e.config.bucketName) === key)) {
        entries.unshift({
          config: {
            id: "r2_primary_binding",
            accountId,
            bucketName,
            accessKeyId: "",
            secretAccessKey: "",
            endpointUrl: "",
            enabled: true,
            priority: 0,
            maxBytes
          },
          client: new WorkerR2BindingAdapter(accountId, bucketName, binding)
        });
      }
    }

    return new AccountManager(entries);
  }

  /**
   * Loads base accounts from Worker env/bindings and merges accounts + custom quotas
   * configured through the Cloudflare Workers Web Admin Console (`registry.enc.json`).
   */
  static async loadWithDynamicRegistry(env: Record<string, unknown>): Promise<AccountManager> {
    const base = AccountManager.fromEnv(env);
    const allBase = base.getAll();
    if (allBase.length === 0) return base;

    const secret = String(env.ADMIN_SECRET ?? env.JWT_SECRET ?? "");
    if (!secret) return base;

    const controlClient = base.getPrimaryControlEntry().client;
    try {
      const dynamicConfigs = await loadDynamicRegistry(controlClient, secret);
      if (dynamicConfigs.length === 0) return base;

      const merged = new Map<string, AccountClientEntry>();
      for (const entry of allBase) {
        merged.set(
          AccountManager.bucketKey(entry.config.accountId, entry.config.bucketName),
          entry
        );
      }
      for (const cfg of dynamicConfigs) {
        const key = AccountManager.bucketKey(cfg.accountId, cfg.bucketName);
        const existing = merged.get(key);
        // Preserve native binding client if this registry entry only overrides quota/enabled/priority
        const useExistingBinding =
          existing && !cfg.accessKeyId && !cfg.secretAccessKey;
        merged.set(key, {
          config: cfg,
          client: useExistingBinding ? existing.client : new R2S3Client(cfg)
        });
      }
      return new AccountManager(Array.from(merged.values()));
    } catch {
      return base;
    }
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
