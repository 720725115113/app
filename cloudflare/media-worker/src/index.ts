import type { MediaRecordData } from "@superapp/contracts";
import { AccountManager, createStorageEngine, ObjectManager } from "@superapp/storage-engine";
import apiApp, { jsonSuccess, mapErrorToResponse, type WorkerEnv } from "@superapp/api-worker";

interface MediaEnv extends WorkerEnv {
  TRANSCODE_WEBHOOK_SECRET?: string;
}

/**
 * Optional standalone Media Worker deployment boundary.
 * Handles transcode completion callbacks from external transcoding runners
 * and delegates streaming/Range/HLS routes to the shared API handler.
 */
export default {
  async fetch(request: Request, env: MediaEnv): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/v1/media/transcode/callback") {
      const requestId = crypto.randomUUID();
      try {
        const secret = request.headers.get("x-transcode-secret");
        if (!env.TRANSCODE_WEBHOOK_SECRET || secret !== env.TRANSCODE_WEBHOOK_SECRET) {
          return new Response("Unauthorized webhook", { status: 401 });
        }
        const payload = (await request.json()) as {
          mediaId: string;
          hlsMasterKey: string;
          variants: MediaRecordData["hlsVariants"];
          thumbnailObjectKey?: string;
        };
        const engine = createStorageEngine(await AccountManager.loadWithDynamicRegistry(env));
        const key = ObjectManager.buildKey("media", "catalog", `${payload.mediaId}.json`);
        const updated = await engine.objectManager.updateJsonCas<MediaRecordData>(key, (cur) => ({
          ...cur,
          playbackMode: "HLS",
          hlsMasterKey: payload.hlsMasterKey,
          hlsVariants: payload.variants,
          thumbnailObjectKey: payload.thumbnailObjectKey ?? cur.thumbnailObjectKey,
          transcodeStatus: "READY"
        }));
        return jsonSuccess(updated?.envelope.data ?? null, requestId);
      } catch (err) {
        return mapErrorToResponse(err, requestId);
      }
    }
    return apiApp.fetch(request, env);
  }
};
