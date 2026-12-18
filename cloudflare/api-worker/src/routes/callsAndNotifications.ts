import {
  generateId,
  registerDeviceSchema,
  startCallSchema,
  type CallSessionData,
  type DeviceRecordData,
  type IceServerConfig,
  type NotificationRecordData,
  type StartCallResponse
} from "@superapp/contracts";
import { ObjectManager } from "@superapp/storage-engine";
import { requireAuth } from "../middleware/authMiddleware.js";
import { jsonSuccess } from "../middleware/response.js";
import { parseJsonBody } from "../middleware/validation.js";
import { HttpError, type RequestContext } from "../types.js";

function callKey(callId: string): string {
  return ObjectManager.buildKey("calls", "call-history", `${callId}.json`);
}

function getIceServers(ctx: RequestContext): IceServerConfig[] {
  const servers: IceServerConfig[] = [{ urls: ["stun:stun.cloudflare.com:3478"] }];
  if (ctx.env.TURN_SERVER_URL) {
    servers.push({
      urls: [ctx.env.TURN_SERVER_URL],
      username: ctx.env.TURN_USERNAME,
      credential: ctx.env.TURN_CREDENTIAL
    });
  }
  return servers;
}

export async function handleStartCall(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, startCallSchema);
  const callId = generateId("cll");
  const now = new Date().toISOString();

  const call: CallSessionData = {
    callId,
    callerId: userId,
    calleeIds: Array.from(new Set(body.calleeIds.filter((id) => id !== userId))),
    conversationId: body.conversationId ?? null,
    callType: body.callType,
    status: "RINGING",
    activeParticipantIds: [userId],
    sfuRoomId: body.calleeIds.length > 1 ? generateId("sfu") : null,
    startedAt: now,
    endedAt: null,
    durationSeconds: 0
  };

  const key = callKey(callId);
  await ctx.engine.objectManager.putJson(key, callId, call);
  for (const participantId of [userId, ...call.calleeIds]) {
    await ctx.engine.indexManager.appendToShardedIndex(`calls/by-user/${participantId}`, {
      id: callId,
      key,
      createdAt: now
    });
  }

  // Create incoming call notification records for callees
  for (const calleeId of call.calleeIds) {
    const notifId = generateId("ntf");
    const notif: NotificationRecordData = {
      notificationId: notifId,
      recipientId: calleeId,
      actorId: userId,
      type: "INCOMING_CALL",
      title: `Incoming ${body.callType.toLowerCase()} call`,
      body: "Tap to answer",
      entityId: callId,
      entityType: "CALL",
      readAt: null
    };
    const nKey = ObjectManager.buildKey("notifications", "records", calleeId, `${notifId}.json`);
    await ctx.engine.objectManager.putJson(nKey, notifId, notif);
    await ctx.engine.indexManager.appendToShardedIndex(`notifications/by-user/${calleeId}`, {
      id: notifId,
      key: nKey,
      createdAt: now
    });
  }

  const base = (ctx.env.PUBLIC_API_BASE_URL ?? ctx.url.origin)
    .replace(/^http/, "ws")
    .replace(/\/+$/, "");
  const resp: StartCallResponse = {
    call,
    iceServers: getIceServers(ctx),
    signalingUrl: `${base}/v1/realtime?callId=${encodeURIComponent(callId)}`
  };

  return jsonSuccess(resp, ctx.requestId, 201);
}

export async function handleJoinCall(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const callId = ctx.params.callId!;
  const key = callKey(callId);
  const existing = await ctx.engine.objectManager.getJson<CallSessionData>(key);
  if (!existing) throw new HttpError(404, "CALL_NOT_FOUND", "Call not found");

  const c = existing.envelope.data;
  if (c.callerId !== userId && !c.calleeIds.includes(userId)) {
    throw new HttpError(403, "FORBIDDEN", "Not invited to this call");
  }

  const updated = await ctx.engine.objectManager.updateJsonCas<CallSessionData>(key, (cur) => ({
    ...cur,
    status: "ACTIVE",
    activeParticipantIds: cur.activeParticipantIds.includes(userId)
      ? cur.activeParticipantIds
      : [...cur.activeParticipantIds, userId]
  }));

  return jsonSuccess(
    {
      call: updated!.envelope.data,
      iceServers: getIceServers(ctx)
    },
    ctx.requestId
  );
}

export async function handleEndCall(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const callId = ctx.params.callId!;
  const key = callKey(callId);
  const existing = await ctx.engine.objectManager.getJson<CallSessionData>(key);
  if (!existing) throw new HttpError(404, "CALL_NOT_FOUND", "Call not found");

  const c = existing.envelope.data;
  if (c.callerId !== userId && !c.calleeIds.includes(userId)) {
    throw new HttpError(403, "FORBIDDEN", "Not part of this call");
  }

  const endedAt = new Date();
  const durationSeconds = c.startedAt
    ? Math.max(0, Math.floor((endedAt.getTime() - new Date(c.startedAt).getTime()) / 1000))
    : 0;

  const updated = await ctx.engine.objectManager.updateJsonCas<CallSessionData>(key, (cur) => ({
    ...cur,
    status: "ENDED",
    endedAt: endedAt.toISOString(),
    durationSeconds
  }));

  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleCallHistory(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const cursor = ctx.url.searchParams.get("cursor");
  const page = await ctx.engine.indexManager.paginateIndex(`calls/by-user/${userId}`, 30, cursor);
  const calls: CallSessionData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<CallSessionData>(item.key);
    if (rec) calls.push(rec.envelope.data);
  }
  return jsonSuccess({ calls, nextCursor: page.nextCursor, hasMore: page.hasMore }, ctx.requestId);
}

export async function handleListNotifications(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const cursor = ctx.url.searchParams.get("cursor");
  const page = await ctx.engine.indexManager.paginateIndex(
    `notifications/by-user/${userId}`,
    30,
    cursor
  );
  const notifications: NotificationRecordData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<NotificationRecordData>(item.key);
    if (rec) notifications.push(rec.envelope.data);
  }
  return jsonSuccess(
    { notifications, nextCursor: page.nextCursor, hasMore: page.hasMore },
    ctx.requestId
  );
}

export async function handleMarkNotificationRead(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const notificationId = ctx.params.notificationId!;
  const nKey = ObjectManager.buildKey("notifications", "records", userId, `${notificationId}.json`);
  const updated = await ctx.engine.objectManager.updateJsonCas<NotificationRecordData>(
    nKey,
    (cur) => ({
      ...cur,
      readAt: cur.readAt ?? new Date().toISOString()
    })
  );
  if (!updated) throw new HttpError(404, "NOTIFICATION_NOT_FOUND", "Notification not found");
  return jsonSuccess(updated.envelope.data, ctx.requestId);
}

export async function handleRegisterDevice(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, registerDeviceSchema);
  const record: DeviceRecordData = {
    deviceId: body.deviceId,
    userId,
    platform: body.platform,
    fcmToken: body.fcmToken,
    appVersion: body.appVersion,
    lastSeenAt: new Date().toISOString()
  };
  const key = ObjectManager.buildKey("identity", "devices", userId, `${body.deviceId}.json`);
  await ctx.engine.objectManager.putJson(key, `${userId}:${body.deviceId}`, record);
  return jsonSuccess(record, ctx.requestId);
}
