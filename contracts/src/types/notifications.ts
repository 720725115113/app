export type NotificationType =
  | "NEW_MESSAGE"
  | "POST_LIKE"
  | "POST_COMMENT"
  | "NEW_FOLLOWER"
  | "INCOMING_CALL"
  | "UPLOAD_COMPLETE"
  | "STORY_REPLY"
  | "SYSTEM_ALERT";

export interface NotificationRecordData {
  notificationId: string;
  recipientId: string;
  actorId: string | null;
  type: NotificationType;
  title: string;
  body: string;
  entityId: string | null;
  entityType: string | null;
  readAt: string | null;
}

export interface RegisterDeviceRequest {
  deviceId: string;
  platform: "android";
  fcmToken: string;
  appVersion: string;
}
