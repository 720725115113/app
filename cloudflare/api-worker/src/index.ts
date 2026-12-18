import { generateId } from "@superapp/contracts";
import { AccountManager, createStorageEngine, type StorageEngine } from "@superapp/storage-engine";
import { jsonSuccess, mapErrorToResponse, withCors } from "./middleware/response.js";
import { dispatchRoute } from "./router.js";
import { handleRealtimeRequest } from "./routes/realtime.js";
import { purgeExpiredStories } from "./routes/socialAndStories.js";
import { verifyJwt } from "./services/securityService.js";
import type { RequestContext, WorkerEnv } from "./types.js";

export { handleRealtimeRequest, jsonSuccess, mapErrorToResponse, verifyJwt };
export type { RequestContext, WorkerEnv };

export function createApiApp(engineOverride?: StorageEngine) {
  return {
    async fetch(request: Request, env: WorkerEnv): Promise<Response> {
      if (request.method === "OPTIONS") {
        return withCors(new Response(null, { status: 204 }));
      }

      const requestId = generateId("req");
      try {
        const engine =
          engineOverride ??
          createStorageEngine(await AccountManager.loadWithDynamicRegistry(env));
        const ctx: RequestContext = {
          request,
          url: new URL(request.url),
          requestId,
          env,
          engine,
          userId: null,
          sessionId: null,
          params: {}
        };
        const response = await dispatchRoute(ctx);
        return withCors(response);
      } catch (err) {
        return withCors(mapErrorToResponse(err, requestId));
      }
    },

    async scheduled(_event: ScheduledEvent, env: WorkerEnv): Promise<void> {
      const engine =
        engineOverride ??
        createStorageEngine(await AccountManager.loadWithDynamicRegistry(env));
      await engine.recoveryManager.recoverExpiredReservations();
      await purgeExpiredStories(engine);
    }
  };
}

export default createApiApp();
