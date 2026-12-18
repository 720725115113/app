import {
  generateId,
  type ChatMessageData,
  type ConversationData,
  type RealtimeWsEvent,
  type StorageObjectMetadataData
} from "@superapp/contracts";
import { AccountManager, createStorageEngine, ObjectManager, UploadManager, type StorageEngine } from "@superapp/storage-engine";
import { requireAuth } from "../middleware/authMiddleware.js";
import { jsonSuccess, mapErrorToResponse } from "../middleware/response.js";
import type { RequestContext, WorkerEnv } from "../types.js";

/**
 * In-isolate WebSocket connection registry.
 * Without Durable Objects, fan-out covers connections attached to the same Worker isolate;
 * persistent chat history is always written to R2 before confirming STORED.
 */
const activeSockets = new Map<string, Set<WebSocket>>();

function addSocket(userId: string, ws: WebSocket): void {
  let set = activeSockets.get(userId);
  if (!set) {
    set = new Set();
    activeSockets.set(userId, set);
  }
  set.add(ws);
}

function removeSocket(userId: string, ws: WebSocket): void {
  const set = activeSockets.get(userId);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) activeSockets.delete(userId);
}

export function broadcastToUsers(userIds: string[], event: RealtimeWsEvent): void {
  for (const userId of userIds) {
    broadcastToUser(userId, event);
  }
}

function broadcastToUser(userId: string, event: RealtimeWsEvent): void {
  const set = activeSockets.get(userId);
  if (!set) return;
  const payload = JSON.stringify(event);
  for (const ws of set) {
    try {
      ws.send(payload);
    } catch {
      set.delete(ws);
    }
  }
}

export async function handleRealtimeWebSocket(ctx: RequestContext): Promise<Response> {
  if (ctx.request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return jsonSuccess(
      {
        service: "realtime",
        websocket: true,
        status: "ok",
        endpoint: "/v1/realtime"
      },
      ctx.requestId
    );
  }

  const { userId } = await requireAuth(ctx);

  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();

  addSocket(userId, server);
  const engine = ctx.engine;

  server.addEventListener("message", async (evt) => {
    try {
      const msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
      const kind = msg.type;

      if (kind === "ping") {
        server.send(JSON.stringify({ type: "pong" }));
        return;
      }

      if (kind === "chat.send") {
        const conversationId = String(msg.conversationId ?? "");
        const convKey = ObjectManager.buildKey("messaging", "conversations", `${conversationId}.json`);
        const convRec = await engine.objectManager.getJson<ConversationData>(convKey);
        if (!convRec || !convRec.envelope.data.participantIds.includes(userId)) {
          server.send(JSON.stringify({ type: "error", message: "Forbidden conversation" }));
          return;
        }

        const messageId = generateId("msg");
        const now = new Date().toISOString();
        const updatedConv = await engine.objectManager.updateJsonCas<ConversationData>(
          convKey,
          (cur) => ({
            ...cur,
            messageSequence: cur.messageSequence + 1,
            lastMessageId: messageId,
            lastMessageAt: now
          })
        );

        const chatMsg: ChatMessageData = {
          messageId,
          conversationId,
          sequence: updatedConv!.envelope.data.messageSequence,
          senderId: userId,
          contentType: (msg.contentType as ChatMessageData["contentType"]) ?? "TEXT",
          text: typeof msg.text === "string" ? msg.text : null,
          attachmentObjectId:
            typeof msg.attachmentObjectId === "string" ? msg.attachmentObjectId : null,
          replyToMessageId:
            typeof msg.replyToMessageId === "string" ? msg.replyToMessageId : null,
          forwardedFromMessageId:
            typeof msg.forwardedFromMessageId === "string" ? msg.forwardedFromMessageId : null,
          editedAt: null,
          deletedForAllAt: null,
          status: "STORED",
          encryptedPayload:
            typeof msg.encryptedPayload === "string" ? msg.encryptedPayload : null,
          createdAt: now
        };

        // Persist to R2 BEFORE confirming/broadcasting STORED
        const mKey = ObjectManager.buildKey(
          "messaging",
          "messages",
          conversationId,
          `${messageId}.json`
        );
        await engine.objectManager.putJson(mKey, messageId, chatMsg, { ifNoneMatch: "*" });
        await engine.indexManager.appendToShardedIndex(`messages/by-chat/${conversationId}`, {
          id: messageId,
          key: mKey,
          createdAt: now
        });

        if (chatMsg.attachmentObjectId) {
          const metaKey = UploadManager.metadataKey(chatMsg.attachmentObjectId);
          const metaRec = await engine.objectManager.getJson<StorageObjectMetadataData>(metaKey);
          if (metaRec && metaRec.envelope.data.ownerId === userId) {
            const participants = updatedConv!.envelope.data.participantIds;
            await engine.objectManager.updateJsonCas<StorageObjectMetadataData>(metaKey, (cur) => ({
              ...cur,
              allowedUserIds: Array.from(new Set([...(cur.allowedUserIds ?? []), ...participants]))
            }));
          }
        }

        const event: RealtimeWsEvent = {
          type: "message.created",
          conversationId,
          message: chatMsg
        };
        for (const participantId of updatedConv!.envelope.data.participantIds) {
          broadcastToUser(participantId, event);
        }
        return;
      }

      if (kind === "typing") {
        const conversationId = String(msg.conversationId ?? "");
        const convRec = await engine.objectManager.getJson<ConversationData>(
          ObjectManager.buildKey("messaging", "conversations", `${conversationId}.json`)
        );
        if (!convRec || !convRec.envelope.data.participantIds.includes(userId)) return;
        const event: RealtimeWsEvent = {
          type: "typing",
          conversationId,
          userId,
          isTyping: Boolean(msg.isTyping)
        };
        for (const participantId of convRec.envelope.data.participantIds) {
          if (participantId !== userId) broadcastToUser(participantId, event);
        }
        return;
      }

      if (kind === "call.signal") {
        const toUserId = String(msg.toUserId ?? "");
        const event: RealtimeWsEvent = {
          type: "call.signal",
          callId: String(msg.callId ?? ""),
          fromUserId: userId,
          toUserId,
          signalType: msg.signalType as "offer" | "answer" | "ice-candidate" | "hangup",
          payload: (msg.payload as Record<string, unknown>) ?? {}
        };
        broadcastToUser(toUserId, event);
      }
    } catch (err) {
      server.send(
        JSON.stringify({
          type: "error",
          message: err instanceof Error ? err.message : "Realtime error"
        })
      );
    }
  });

  server.addEventListener("close", () => {
    removeSocket(userId, server);
  });

  return new Response(null, { status: 101, webSocket: client });
}

export async function handleRealtimeRequest(
  request: Request,
  env: WorkerEnv,
  engineOverride?: StorageEngine
): Promise<Response> {
  const requestId = generateId("rt");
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
    return await handleRealtimeWebSocket(ctx);
  } catch (err) {
    return mapErrorToResponse(err, requestId);
  }
}
