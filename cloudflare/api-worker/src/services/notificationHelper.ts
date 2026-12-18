import {
  generateId,
  type NotificationRecordData,
  type NotificationType
} from "@superapp/contracts";
import { ObjectManager, type StorageEngine } from "@superapp/storage-engine";

export async function createNotification(
  engine: StorageEngine,
  params: {
    recipientId: string;
    actorId: string | null;
    type: NotificationType;
    title: string;
    body: string;
    entityId?: string | null;
    entityType?: string | null;
  }
): Promise<NotificationRecordData | null> {
  if (params.actorId && params.actorId === params.recipientId) {
    return null;
  }
  const notificationId = generateId("ntf");
  const now = new Date().toISOString();
  const notif: NotificationRecordData = {
    notificationId,
    recipientId: params.recipientId,
    actorId: params.actorId,
    type: params.type,
    title: params.title,
    body: params.body,
    entityId: params.entityId ?? null,
    entityType: params.entityType ?? null,
    readAt: null
  };
  const key = ObjectManager.buildKey(
    "notifications",
    "records",
    params.recipientId,
    `${notificationId}.json`
  );
  await engine.objectManager.putJson(key, notificationId, notif);
  await engine.indexManager.appendToShardedIndex(
    `notifications/by-user/${params.recipientId}`,
    {
      id: notificationId,
      key,
      createdAt: now
    }
  );
  return notif;
}
