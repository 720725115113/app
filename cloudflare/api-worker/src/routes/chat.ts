import {
  createChatSchema,
  editMessageSchema,
  generateId,
  sendMessageSchema,
  type ChatMessageData,
  type ConversationData,
  type MessageReceiptData,
  type ParticipantData,
  type ParticipantRole
} from "@superapp/contracts";
import { ObjectManager } from "@superapp/storage-engine";
import { z } from "zod";
import { requireAuth } from "../middleware/authMiddleware.js";
import { jsonSuccess } from "../middleware/response.js";
import { parseJsonBody } from "../middleware/validation.js";
import { createNotification } from "../services/notificationHelper.js";
import { HttpError, type RequestContext } from "../types.js";
import { UploadManager } from "@superapp/storage-engine";
import type { StorageObjectMetadataData } from "@superapp/contracts";
import { broadcastToUsers } from "./realtime.js";

const addMemberSchema = z.object({
  userId: z.string().min(4),
  role: z.enum(["ADMIN", "MEMBER"]).default("MEMBER")
});

const receiptSchema = z.object({
  messageId: z.string().min(4),
  status: z.enum(["DELIVERED", "READ"])
});

function conversationKey(chatId: string): string {
  return ObjectManager.buildKey("messaging", "conversations", `${chatId}.json`);
}

function participantKey(chatId: string, userId: string): string {
  return ObjectManager.buildKey("messaging", "participants", chatId, `${userId}.json`);
}

function messageKey(chatId: string, messageId: string): string {
  return ObjectManager.buildKey("messaging", "messages", chatId, `${messageId}.json`);
}

async function assertParticipant(
  ctx: RequestContext,
  chatId: string,
  userId: string
): Promise<{ conversation: ConversationData; participant: ParticipantData }> {
  const convRec = await ctx.engine.objectManager.getJson<ConversationData>(conversationKey(chatId));
  if (!convRec) throw new HttpError(404, "CHAT_NOT_FOUND", "Conversation not found");
  const partRec = await ctx.engine.objectManager.getJson<ParticipantData>(
    participantKey(chatId, userId)
  );
  if (!partRec || !convRec.envelope.data.participantIds.includes(userId)) {
    throw new HttpError(403, "NOT_A_PARTICIPANT", "You are not a member of this conversation");
  }
  return {
    conversation: convRec.envelope.data,
    participant: partRec.envelope.data
  };
}

export async function handleListChats(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const cursor = ctx.url.searchParams.get("cursor");
  const page = await ctx.engine.indexManager.paginateIndex(`chats/by-user/${userId}`, 30, cursor);
  const chats: ConversationData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<ConversationData>(item.key);
    if (rec && rec.envelope.data.participantIds.includes(userId)) {
      chats.push(rec.envelope.data);
    }
  }
  return jsonSuccess({ chats, nextCursor: page.nextCursor, hasMore: page.hasMore }, ctx.requestId);
}

export async function handleCreateChat(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, createChatSchema);
  const uniqueMembers = Array.from(new Set([userId, ...body.participantIds]));
  if (body.type === "DIRECT" && uniqueMembers.length !== 2) {
    throw new HttpError(400, "INVALID_DIRECT_CHAT", "Direct chat must have exactly 2 unique users");
  }

  const chatId = generateId(body.type === "GROUP" ? "grp" : "cht");
  const conv: ConversationData = {
    conversationId: chatId,
    type: body.type,
    title: body.type === "GROUP" ? body.title ?? "New Group" : null,
    description: body.description ?? null,
    avatarObjectId: null,
    createdBy: userId,
    participantIds: uniqueMembers,
    pinnedMessageIds: [],
    inviteCode: body.type === "GROUP" ? generateId("inv") : null,
    lastMessageId: null,
    lastMessageAt: null,
    messageSequence: 0
  };

  const cKey = conversationKey(chatId);
  await ctx.engine.objectManager.putJson(cKey, chatId, conv, { ifNoneMatch: "*" });

  const now = new Date().toISOString();
  for (const memberId of uniqueMembers) {
    const role: ParticipantRole = memberId === userId ? "OWNER" : "MEMBER";
    const part: ParticipantData = {
      conversationId: chatId,
      userId: memberId,
      role,
      joinedAt: now,
      mutedUntil: null,
      lastReadSequence: 0
    };
    await ctx.engine.objectManager.putJson(
      participantKey(chatId, memberId),
      `${chatId}:${memberId}`,
      part
    );
    await ctx.engine.indexManager.appendToShardedIndex(`chats/by-user/${memberId}`, {
      id: chatId,
      key: cKey,
      createdAt: now
    });
  }

  return jsonSuccess(conv, ctx.requestId, 201);
}

export async function handleGetChat(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  const { conversation } = await assertParticipant(ctx, chatId, userId);
  return jsonSuccess(conversation, ctx.requestId);
}

export async function handleListMessages(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  await assertParticipant(ctx, chatId, userId);

  const cursor = ctx.url.searchParams.get("cursor");
  const query = ctx.url.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const page = await ctx.engine.indexManager.paginateIndex(
    `messages/by-chat/${chatId}`,
    40,
    cursor,
    true
  );

  const messages: ChatMessageData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<ChatMessageData>(item.key);
    if (!rec) continue;
    const m = rec.envelope.data;
    if (query && !(m.text ?? "").toLowerCase().includes(query)) continue;
    messages.push(m);
  }

  return jsonSuccess({ messages, nextCursor: page.nextCursor, hasMore: page.hasMore }, ctx.requestId);
}

export async function handleSendMessage(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  await assertParticipant(ctx, chatId, userId);

  const body = await parseJsonBody(ctx.request, sendMessageSchema);
  if (!body.text && !body.attachmentObjectId && !body.encryptedPayload) {
    throw new HttpError(400, "EMPTY_MESSAGE", "Message requires text, attachment, or ciphertext");
  }

  const messageId = generateId("msg");
  const now = new Date().toISOString();

  // Atomically advance conversation sequence counter via ETag CAS before confirming STORED
  const updatedConv = await ctx.engine.objectManager.updateJsonCas<ConversationData>(
    conversationKey(chatId),
    (cur) => ({
      ...cur,
      messageSequence: cur.messageSequence + 1,
      lastMessageId: messageId,
      lastMessageAt: now
    })
  );
  const seq = updatedConv!.envelope.data.messageSequence;

  const msg: ChatMessageData = {
    messageId,
    conversationId: chatId,
    sequence: seq,
    senderId: userId,
    contentType: body.contentType,
    text: body.text ?? null,
    attachmentObjectId: body.attachmentObjectId ?? null,
    replyToMessageId: body.replyToMessageId ?? null,
    forwardedFromMessageId: body.forwardedFromMessageId ?? null,
    editedAt: null,
    deletedForAllAt: null,
    status: "STORED",
    encryptedPayload: body.encryptedPayload ?? null,
    createdAt: now
  };

  const mKey = messageKey(chatId, messageId);
  await ctx.engine.objectManager.putJson(mKey, messageId, msg, { ifNoneMatch: "*" });
  await ctx.engine.indexManager.appendToShardedIndex(`messages/by-chat/${chatId}`, {
    id: messageId,
    key: mKey,
    createdAt: now
  });

  if (body.attachmentObjectId) {
    const metaKey = UploadManager.metadataKey(body.attachmentObjectId);
    const metaRec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(metaKey);
    if (metaRec && metaRec.envelope.data.ownerId === userId) {
      const participants = updatedConv!.envelope.data.participantIds;
      await ctx.engine.objectManager.updateJsonCas<StorageObjectMetadataData>(metaKey, (cur) => ({
        ...cur,
        allowedUserIds: Array.from(new Set([...(cur.allowedUserIds ?? []), ...participants]))
      }));
    }
  }

  broadcastToUsers(updatedConv!.envelope.data.participantIds, {
    type: "message.created",
    conversationId: chatId,
    message: msg
  });

  for (const participantId of updatedConv!.envelope.data.participantIds) {
    if (participantId === userId) continue;
    await createNotification(ctx.engine, {
      recipientId: participantId,
      actorId: userId,
      type: "NEW_MESSAGE",
      title: updatedConv!.envelope.data.title ?? "New message",
      body: body.text?.slice(0, 120) ?? "Sent an attachment",
      entityId: chatId,
      entityType: "CONVERSATION"
    });
  }

  return jsonSuccess(msg, ctx.requestId, 201);
}

export async function handleEditMessage(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  const messageId = ctx.params.messageId!;
  await assertParticipant(ctx, chatId, userId);

  const body = await parseJsonBody(ctx.request, editMessageSchema);
  const mKey = messageKey(chatId, messageId);
  const existing = await ctx.engine.objectManager.getJson<ChatMessageData>(mKey);
  if (!existing) throw new HttpError(404, "MESSAGE_NOT_FOUND", "Message not found");
  if (existing.envelope.data.senderId !== userId) {
    throw new HttpError(403, "FORBIDDEN", "Only the sender can edit a message");
  }

  const updated = await ctx.engine.objectManager.updateJsonCas<ChatMessageData>(mKey, (cur) => ({
    ...cur,
    text: body.text,
    editedAt: new Date().toISOString()
  }));
  const { conversation } = await assertParticipant(ctx, chatId, userId);
  broadcastToUsers(conversation.participantIds, {
    type: "message.updated",
    conversationId: chatId,
    messageId,
    text: updated!.envelope.data.text,
    editedAt: updated!.envelope.data.editedAt,
    deletedForAllAt: updated!.envelope.data.deletedForAllAt
  });
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleDeleteMessage(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  const messageId = ctx.params.messageId!;
  const { participant } = await assertParticipant(ctx, chatId, userId);

  const mKey = messageKey(chatId, messageId);
  const existing = await ctx.engine.objectManager.getJson<ChatMessageData>(mKey);
  if (!existing) throw new HttpError(404, "MESSAGE_NOT_FOUND", "Message not found");
  const canDelete =
    existing.envelope.data.senderId === userId ||
    participant.role === "OWNER" ||
    participant.role === "ADMIN";
  if (!canDelete) {
    throw new HttpError(403, "FORBIDDEN", "Insufficient permissions to delete message");
  }

  const updated = await ctx.engine.objectManager.updateJsonCas<ChatMessageData>(mKey, (cur) => ({
    ...cur,
    text: null,
    attachmentObjectId: null,
    encryptedPayload: null,
    deletedForAllAt: new Date().toISOString()
  }));
  const { conversation } = await assertParticipant(ctx, chatId, userId);
  broadcastToUsers(conversation.participantIds, {
    type: "message.updated",
    conversationId: chatId,
    messageId,
    text: null,
    editedAt: updated!.envelope.data.editedAt,
    deletedForAllAt: updated!.envelope.data.deletedForAllAt
  });
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleReactMessage(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  const messageId = ctx.params.messageId!;
  await assertParticipant(ctx, chatId, userId);

  const body = await parseJsonBody(
    ctx.request,
    z.object({ emoji: z.string().trim().min(1).max(16) })
  );
  const mKey = messageKey(chatId, messageId);
  const existing = await ctx.engine.objectManager.getJson<ChatMessageData>(mKey);
  if (!existing) throw new HttpError(404, "MESSAGE_NOT_FOUND", "Message not found");

  const updated = await ctx.engine.objectManager.updateJsonCas<ChatMessageData>(mKey, (cur) => {
    const reactions: Record<string, string[]> = { ...(cur.reactions ?? {}) };
    const currentList = reactions[body.emoji] ?? [];
    if (currentList.includes(userId)) {
      const filtered = currentList.filter((id) => id !== userId);
      if (filtered.length === 0) {
        delete reactions[body.emoji];
      } else {
        reactions[body.emoji] = filtered;
      }
    } else {
      reactions[body.emoji] = [...currentList, userId];
    }
    return {
      ...cur,
      reactions
    };
  });
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleMessageReceipt(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  await assertParticipant(ctx, chatId, userId);

  const body = await parseJsonBody(ctx.request, receiptSchema);
  const now = new Date().toISOString();
  const rKey = ObjectManager.buildKey("messaging", "receipts", chatId, `${body.messageId}_${userId}.json`);
  const existing = await ctx.engine.objectManager.getJson<MessageReceiptData>(rKey);
  const receipt: MessageReceiptData = {
    messageId: body.messageId,
    conversationId: chatId,
    userId,
    deliveredAt: existing?.envelope.data.deliveredAt ?? now,
    readAt: body.status === "READ" ? now : existing?.envelope.data.readAt ?? null
  };
  await ctx.engine.objectManager.putJson(rKey, `${body.messageId}:${userId}`, receipt);
  const { conversation } = await assertParticipant(ctx, chatId, userId);
  broadcastToUsers(conversation.participantIds, {
    type: "message.receipt",
    conversationId: chatId,
    messageId: body.messageId,
    userId,
    status: body.status,
    timestamp: now
  });
  return jsonSuccess(receipt, ctx.requestId);
}

export async function handleCreateGroup(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const raw = await parseJsonBody(
    ctx.request,
    z.object({
      title: z.string().trim().min(1).max(100),
      description: z.string().trim().max(500).nullish().transform((v) => v ?? undefined),
      participantIds: z.array(z.string().min(4)).default([])
    })
  );
  const uniqueMembers = Array.from(new Set([userId, ...(raw.participantIds ?? [])]));
  const chatId = generateId("grp");
  const now = new Date().toISOString();
  const conv: ConversationData = {
    conversationId: chatId,
    type: "GROUP",
    title: raw.title,
    description: raw.description ?? null,
    avatarObjectId: null,
    createdBy: userId,
    participantIds: uniqueMembers,
    pinnedMessageIds: [],
    inviteCode: generateId("inv"),
    lastMessageId: null,
    lastMessageAt: null,
    messageSequence: 0
  };
  const cKey = conversationKey(chatId);
  await ctx.engine.objectManager.putJson(cKey, chatId, conv);
  if (conv.inviteCode) {
    await ctx.engine.objectManager.putJson(
      ObjectManager.buildKey("messaging", "invites", `${conv.inviteCode}.json`),
      conv.inviteCode,
      { groupId: chatId }
    );
  }
  for (const memberId of uniqueMembers) {
    const part: ParticipantData = {
      conversationId: chatId,
      userId: memberId,
      role: memberId === userId ? "OWNER" : "MEMBER",
      joinedAt: now,
      mutedUntil: null,
      lastReadSequence: 0
    };
    await ctx.engine.objectManager.putJson(
      participantKey(chatId, memberId),
      `${chatId}:${memberId}`,
      part
    );
    await ctx.engine.indexManager.appendToShardedIndex(`chats/by-user/${memberId}`, {
      id: chatId,
      key: cKey,
      createdAt: now
    });
  }
  return jsonSuccess(conv, ctx.requestId, 201);
}

export async function handleAddGroupMember(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const groupId = ctx.params.groupId!;
  const { conversation, participant } = await assertParticipant(ctx, groupId, userId);
  if (conversation.type !== "GROUP") {
    throw new HttpError(400, "NOT_A_GROUP", "Cannot add members to a direct conversation");
  }
  if (participant.role !== "OWNER" && participant.role !== "ADMIN") {
    throw new HttpError(403, "FORBIDDEN", "Only group admins can add members");
  }

  const body = await parseJsonBody(ctx.request, addMemberSchema);
  const now = new Date().toISOString();
  const updated = await ctx.engine.objectManager.updateJsonCas<ConversationData>(
    conversationKey(groupId),
    (cur) => ({
      ...cur,
      participantIds: cur.participantIds.includes(body.userId)
        ? cur.participantIds
        : [...cur.participantIds, body.userId]
    })
  );

  await ctx.engine.objectManager.putJson(
    participantKey(groupId, body.userId),
    `${groupId}:${body.userId}`,
    {
      conversationId: groupId,
      userId: body.userId,
      role: body.role ?? "MEMBER",
      joinedAt: now,
      mutedUntil: null,
      lastReadSequence: 0
    } satisfies ParticipantData
  );

  await ctx.engine.indexManager.appendToShardedIndex(`chats/by-user/${body.userId}`, {
    id: groupId,
    key: conversationKey(groupId),
    createdAt: now
  });

  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleRemoveGroupMember(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const groupId = ctx.params.groupId!;
  const targetUserId = ctx.params.userId!;
  const { participant } = await assertParticipant(ctx, groupId, userId);
  const isSelfLeave = userId === targetUserId;
  if (!isSelfLeave && participant.role !== "OWNER" && participant.role !== "ADMIN") {
    throw new HttpError(403, "FORBIDDEN", "Only group admins can remove members");
  }

  const updated = await ctx.engine.objectManager.updateJsonCas<ConversationData>(
    conversationKey(groupId),
    (cur) => ({
      ...cur,
      participantIds: cur.participantIds.filter((id) => id !== targetUserId)
    })
  );
  await ctx.engine.objectManager.deleteKey(participantKey(groupId, targetUserId));
  await ctx.engine.indexManager.removeFromShardedIndex(`chats/by-user/${targetUserId}`, groupId);

  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handlePinMessage(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  await assertParticipant(ctx, chatId, userId);
  const body = await parseJsonBody(ctx.request, z.object({ messageId: z.string().min(4) }));
  const updated = await ctx.engine.objectManager.updateJsonCas<ConversationData>(
    conversationKey(chatId),
    (cur) => ({
      ...cur,
      pinnedMessageIds: cur.pinnedMessageIds.includes(body.messageId)
        ? cur.pinnedMessageIds
        : [...cur.pinnedMessageIds, body.messageId]
    })
  );
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleUnpinMessage(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  const messageId = ctx.params.messageId!;
  await assertParticipant(ctx, chatId, userId);
  const updated = await ctx.engine.objectManager.updateJsonCas<ConversationData>(
    conversationKey(chatId),
    (cur) => ({
      ...cur,
      pinnedMessageIds: cur.pinnedMessageIds.filter((id) => id !== messageId)
    })
  );
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleUpdateGroup(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const groupId = ctx.params.groupId!;
  const { conversation, participant } = await assertParticipant(ctx, groupId, userId);
  if (conversation.type !== "GROUP") {
    throw new HttpError(400, "NOT_A_GROUP", "Not a group conversation");
  }
  if (participant.role !== "OWNER" && participant.role !== "ADMIN") {
    throw new HttpError(403, "FORBIDDEN", "Only group admins can update group info");
  }
  const body = await parseJsonBody(
    ctx.request,
    z.object({
      title: z.string().trim().min(1).max(100).optional(),
      description: z.string().trim().max(500).nullable().optional(),
      avatarObjectId: z.string().trim().min(4).nullable().optional()
    })
  );
  const updated = await ctx.engine.objectManager.updateJsonCas<ConversationData>(
    conversationKey(groupId),
    (cur) => ({
      ...cur,
      title: body.title ?? cur.title,
      description: body.description !== undefined ? body.description : cur.description,
      avatarObjectId: body.avatarObjectId !== undefined ? body.avatarObjectId : cur.avatarObjectId
    })
  );
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleJoinGroupByInvite(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const inviteCode = ctx.params.inviteCode!;
  const inviteRec = await ctx.engine.objectManager.getJson<{ groupId: string }>(
    ObjectManager.buildKey("messaging", "invites", `${inviteCode}.json`)
  );
  if (!inviteRec) throw new HttpError(404, "INVALID_INVITE", "Invite link is invalid");

  const groupId = inviteRec.envelope.data.groupId;
  const now = new Date().toISOString();
  const updated = await ctx.engine.objectManager.updateJsonCas<ConversationData>(
    conversationKey(groupId),
    (cur) => ({
      ...cur,
      participantIds: cur.participantIds.includes(userId)
        ? cur.participantIds
        : [...cur.participantIds, userId]
    })
  );
  await ctx.engine.objectManager.putJson(
    participantKey(groupId, userId),
    `${groupId}:${userId}`,
    {
      conversationId: groupId,
      userId,
      role: "MEMBER",
      joinedAt: now,
      mutedUntil: null,
      lastReadSequence: 0
    } satisfies ParticipantData
  );
  await ctx.engine.indexManager.appendToShardedIndex(`chats/by-user/${userId}`, {
    id: groupId,
    key: conversationKey(groupId),
    createdAt: now
  });
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleMuteChat(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const chatId = ctx.params.chatId!;
  await assertParticipant(ctx, chatId, userId);
  const body = await parseJsonBody(
    ctx.request,
    z.object({ mutedUntil: z.string().nullable() })
  );
  const updated = await ctx.engine.objectManager.updateJsonCas<ParticipantData>(
    participantKey(chatId, userId),
    (cur) => ({
      ...cur,
      mutedUntil: body.mutedUntil
    })
  );
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}
