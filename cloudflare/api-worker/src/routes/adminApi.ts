import {
  generateId,
  sha256Hex,
  type R2AccountConfig
} from "@superapp/contracts";
import {
  AccountManager,
  BYTES_PER_GB,
  createStorageEngine,
  loadDynamicRegistry,
  R2S3Client,
  removeDynamicRegistryAccount,
  upsertDynamicRegistryAccount,
  type StoredRegistryAccount
} from "@superapp/storage-engine";
import { z } from "zod";
import { jsonSuccess } from "../middleware/response.js";
import { parseJsonBody } from "../middleware/validation.js";
import { HttpError, type RequestContext } from "../types.js";

const upsertAccountSchema = z.object({
  accountId: z.string().trim().min(4).max(128),
  bucketName: z.string().trim().min(2).max(128),
  accessKeyId: z.string().trim().min(4).max(256).optional().default(""),
  secretAccessKey: z.string().trim().min(4).max(256).optional().default(""),
  endpointUrl: z.string().trim().optional(),
  quotaBytes: z.number().int().positive().optional(),
  quotaGb: z.number().positive().optional(),
  quotaMb: z.number().positive().optional(),
  priority: z.number().int().min(0).max(1000).default(10),
  enabled: z.boolean().default(true)
});

const updateQuotaSchema = z.object({
  accountId: z.string().trim().min(2),
  bucketName: z.string().trim().min(2),
  quotaBytes: z.number().int().positive().optional(),
  quotaGb: z.number().positive().optional(),
  quotaMb: z.number().positive().optional(),
  priority: z.number().int().min(0).max(1000).optional(),
  enabled: z.boolean().optional()
});

const removeAccountSchema = z.object({
  accountId: z.string().trim().min(2),
  bucketName: z.string().trim().min(2)
});

const simulateUploadSchema = z.object({
  sizeBytes: z.number().int().positive().max(20 * 1024 * 1024).default(1024 * 1024),
  fileName: z.string().trim().min(1).max(120).optional()
});

function getAdminSecret(ctx: RequestContext): string {
  const secret = String(ctx.env.ADMIN_SECRET ?? ctx.env.JWT_SECRET ?? "");
  if (!secret) {
    throw new HttpError(
      503,
      "ADMIN_NOT_CONFIGURED",
      "Set ADMIN_SECRET (or JWT_SECRET) in Cloudflare Worker Variables & Secrets"
    );
  }
  return secret;
}

function constantTimeStrEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function requireAdmin(ctx: RequestContext): string {
  const expected = getAdminSecret(ctx);
  const provided =
    ctx.request.headers.get("x-admin-secret") ??
    ctx.request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";
  if (!provided || !constantTimeStrEqual(provided, expected)) {
    throw new HttpError(401, "ADMIN_UNAUTHORIZED", "Invalid Admin Secret");
  }
  return expected;
}

function resolveQuotaBytes(input: {
  quotaBytes?: number;
  quotaGb?: number;
  quotaMb?: number;
}): number {
  if (input.quotaBytes && input.quotaBytes > 0) return input.quotaBytes;
  if (input.quotaMb && input.quotaMb > 0) return Math.round(input.quotaMb * 1024 * 1024);
  if (input.quotaGb && input.quotaGb > 0) return Math.round(input.quotaGb * BYTES_PER_GB);
  return 9 * BYTES_PER_GB;
}

export async function handleAdminStatus(ctx: RequestContext): Promise<Response> {
  requireAdmin(ctx);
  const entries = ctx.engine.accountManager.getAll();
  if (entries.length === 0) {
    return jsonSuccess(
      {
        configured: false,
        buckets: [],
        totalMaxBytes: 0,
        totalUsedBytes: 0,
        totalReservedBytes: 0,
        totalAvailableBytes: 0
      },
      ctx.requestId
    );
  }
  const overview = await ctx.engine.manifestManager.getClusterStorageOverview();
  return jsonSuccess({ configured: true, ...overview }, ctx.requestId);
}

export async function handleAdminUpsertAccount(ctx: RequestContext): Promise<Response> {
  const secret = requireAdmin(ctx);
  if (ctx.engine.accountManager.getAll().length === 0) {
    throw new HttpError(
      400,
      "PRIMARY_R2_MISSING",
      "Bind a primary R2 bucket (`R2_PRIMARY`) or configure `R2_1_*` in Cloudflare Worker settings first."
    );
  }

  const body = await parseJsonBody(ctx.request, upsertAccountSchema);
  const maxBytes = resolveQuotaBytes(body);
  const endpointUrl =
    body.endpointUrl && body.endpointUrl.length > 0
      ? body.endpointUrl
      : `https://${body.accountId}.r2.cloudflarestorage.com`;

  const entryConfig: StoredRegistryAccount = {
    id: `dyn_${body.accountId}_${body.bucketName}`,
    accountId: body.accountId,
    bucketName: body.bucketName,
    accessKeyId: body.accessKeyId ?? "",
    secretAccessKey: body.secretAccessKey ?? "",
    endpointUrl,
    enabled: body.enabled ?? true,
    priority: body.priority ?? 10,
    maxBytes
  };

  // Verify connectivity before persisting external S3 credentials
  if (entryConfig.accessKeyId && entryConfig.secretAccessKey) {
    const testClient = new R2S3Client(entryConfig as R2AccountConfig);
    try {
      await testClient.putObject(
        `system/health/${body.accountId}_${body.bucketName}.txt`,
        new Date().toISOString(),
        { contentType: "text/plain" }
      );
    } catch (err) {
      throw new HttpError(
        400,
        "R2_CONNECTION_FAILED",
        `Failed to connect to R2 bucket ${body.accountId}/${body.bucketName}: ${
          err instanceof Error ? err.message : "unknown error"
        }`
      );
    }
  }

  const controlClient = ctx.engine.accountManager.getPrimaryControlEntry().client;
  await upsertDynamicRegistryAccount(controlClient, secret, entryConfig);

  // Reload merged AccountManager and initialize/update the bucket manifest with new quota
  const reloaded = await AccountManager.loadWithDynamicRegistry(ctx.env);
  const activeManager = reloaded.getAll().length > 0 ? reloaded : ctx.engine.accountManager;
  const freshEngine = createStorageEngine(activeManager);

  // If the account was added in-memory (e.g. unit tests without loadWithDynamicRegistry override),
  // ensure manifest update runs on the right client.
  const targetEntry = activeManager.getAll().find(
    (e) => e.config.accountId === body.accountId && e.config.bucketName === body.bucketName
  );
  if (targetEntry) {
    await freshEngine.bucketManager.updateManifestCas(
      body.accountId,
      body.bucketName,
      (cur) => {
        const isFull = cur.usedBytes + cur.reservedBytes >= maxBytes;
        return {
          ...cur,
          maxBytes,
          health: !(body.enabled ?? true) ? "DISABLED" : isFull ? "FULL" : "HEALTHY",
          lastCheckedAt: new Date().toISOString(),
          consecutiveFailures: 0
        };
      }
    );
  }

  const overview = await freshEngine.manifestManager.getClusterStorageOverview();
  return jsonSuccess(overview, ctx.requestId, 201);
}

export async function handleAdminUpdateQuota(ctx: RequestContext): Promise<Response> {
  const secret = requireAdmin(ctx);
  const body = await parseJsonBody(ctx.request, updateQuotaSchema);

  const existingEntry = ctx.engine.accountManager.getEntry(body.accountId, body.bucketName);
  const currentManifest = await ctx.engine.bucketManager.loadOrInitManifest(existingEntry);

  const nextMaxBytes =
    body.quotaBytes || body.quotaGb || body.quotaMb
      ? resolveQuotaBytes(body)
      : currentManifest.envelope.data.maxBytes;
  const nextEnabled = body.enabled ?? existingEntry.config.enabled;
  const nextPriority = body.priority ?? existingEntry.config.priority;

  const controlClient = ctx.engine.accountManager.getPrimaryControlEntry().client;
  const existingDyn = await loadDynamicRegistry(controlClient, secret);
  const match = existingDyn.find(
    (a) => a.accountId === body.accountId && a.bucketName === body.bucketName
  );

  await upsertDynamicRegistryAccount(controlClient, secret, {
    id: match?.id ?? existingEntry.config.id,
    accountId: body.accountId,
    bucketName: body.bucketName,
    accessKeyId: match?.accessKeyId ?? existingEntry.config.accessKeyId,
    secretAccessKey: match?.secretAccessKey ?? existingEntry.config.secretAccessKey,
    endpointUrl: match?.endpointUrl ?? existingEntry.config.endpointUrl,
    enabled: nextEnabled,
    priority: nextPriority,
    maxBytes: nextMaxBytes
  });

  await ctx.engine.bucketManager.updateManifestCas(body.accountId, body.bucketName, (cur) => {
    const isFull = cur.usedBytes + cur.reservedBytes >= nextMaxBytes;
    return {
      ...cur,
      maxBytes: nextMaxBytes,
      health: !nextEnabled ? "DISABLED" : isFull ? "FULL" : "HEALTHY"
    };
  });

  const updatedOverview = await ctx.engine.manifestManager.getClusterStorageOverview();
  return jsonSuccess(updatedOverview, ctx.requestId);
}

export async function handleAdminDeleteAccount(ctx: RequestContext): Promise<Response> {
  const secret = requireAdmin(ctx);
  const body = await parseJsonBody(ctx.request, removeAccountSchema);
  const controlClient = ctx.engine.accountManager.getPrimaryControlEntry().client;
  await removeDynamicRegistryAccount(controlClient, secret, body.accountId, body.bucketName);
  return jsonSuccess({ removed: true, accountId: body.accountId, bucketName: body.bucketName }, ctx.requestId);
}

export async function handleAdminTestBuckets(ctx: RequestContext): Promise<Response> {
  requireAdmin(ctx);
  const results = [];
  for (const entry of ctx.engine.accountManager.getAll()) {
    const status = await ctx.engine.bucketManager.checkBucketHealth(entry);
    results.push({
      accountId: entry.config.accountId,
      bucketName: entry.config.bucketName,
      status
    });
  }
  return jsonSuccess({ results }, ctx.requestId);
}

/**
 * Lets the admin run a live test upload right from the Cloudflare Workers webpage
 * to verify automatic quota fill and overflow into the next R2 bucket.
 */
export async function handleAdminSimulateUpload(ctx: RequestContext): Promise<Response> {
  requireAdmin(ctx);
  const body = await parseJsonBody(ctx.request, simulateUploadSchema);
  const sizeBytes = body.sizeBytes ?? 1024 * 1024;
  const payload = new Uint8Array(sizeBytes).fill(83);
  const checksum = await sha256Hex(payload);
  const fileName = body.fileName ?? `overflow-test-${Date.now()}.bin`;

  const init = await ctx.engine.uploadManager.initUpload(
    "admin_console",
    {
      fileName,
      contentType: "application/octet-stream",
      sizeBytes,
      checksumSha256: checksum,
      category: "document",
      idempotencyKey: generateId("sim")
    },
    0,
    1024 * BYTES_PER_GB
  );

  const targetClient = ctx.engine.accountManager.getClient(init.accountId, init.bucketName);
  await targetClient.putObject(init.objectKey, payload, { contentType: "application/octet-stream" });

  const meta = await ctx.engine.uploadManager.completeUpload("admin_console", {
    objectId: init.objectId,
    reservationId: init.reservationId
  });
  const overview = await ctx.engine.manifestManager.getClusterStorageOverview();
  return jsonSuccess({ uploaded: meta, overview }, ctx.requestId, 201);
}
