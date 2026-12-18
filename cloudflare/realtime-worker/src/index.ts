import { handleRealtimeRequest, type WorkerEnv } from "@superapp/api-worker";

/**
 * Optional standalone Realtime Worker deployment boundary.
 * Shares WebSocket chat, typing, WebRTC signaling, JWT/session verification,
 * and dynamic R2 registry loading with api-worker.
 */
export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRealtimeRequest(request, env);
  }
};
