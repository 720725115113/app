import { z } from "zod";

export const registerSchema = z
  .object({
    displayName: z.string().trim().min(2).max(64),
    email: z
      .union([z.string().trim().length(0), z.string().trim().email().max(254)])
      .nullish()
      .transform((v): string | undefined => (v === null || v === undefined || v === "" ? undefined : v)),
    phone: z
      .union([
        z.string().trim().length(0),
        z
          .string()
          .trim()
          .regex(/^\+?[1-9]\d{6,14}$/, "Phone must be in E.164 format")
      ])
      .nullish()
      .transform((v): string | undefined => (v === null || v === undefined || v === "" ? undefined : v)),
    password: z.string().min(8).max(128),
    deviceId: z.string().trim().min(4).max(128),
    deviceName: z
      .string()
      .trim()
      .max(128)
      .nullish()
      .transform((v): string | undefined => v ?? undefined)
  })
  .refine((v) => Boolean(v.email || v.phone), {
    message: "Either email or phone is required"
  });

export const loginEmailSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
  deviceId: z.string().trim().min(4).max(128),
  deviceName: z
    .string()
    .trim()
    .max(128)
    .nullish()
    .transform((v): string | undefined => v ?? undefined)
});

export const loginPhoneSchema = z.object({
  phone: z
    .string()
    .trim()
    .regex(/^\+?[1-9]\d{6,14}$/, "Phone must be in E.164 format"),
  password: z.string().min(1).max(128),
  deviceId: z.string().trim().min(4).max(128),
  deviceName: z
    .string()
    .trim()
    .max(128)
    .nullish()
    .transform((v): string | undefined => v ?? undefined)
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(16).max(512),
  deviceId: z.string().trim().min(4).max(128)
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128)
});

export const passwordResetSchema = z.object({
  identifier: z.string().trim().min(3).max(254),
  identifierType: z.enum(["email", "phone"]),
  recoveryCode: z.string().trim().min(8).max(64),
  newPassword: z.string().min(8).max(128)
});

export const uploadInitSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  contentType: z.string().trim().min(3).max(128),
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024 * 1024),
  checksumSha256: z
    .string()
    .trim()
    .regex(/^[a-fA-F0-9]{64}$/, "checksumSha256 must be 64-char hex"),
  category: z.enum(["json", "video", "music", "image", "document", "backup"]),
  folderId: z.string().trim().min(1).max(128).nullable().optional(),
  idempotencyKey: z
    .string()
    .trim()
    .min(8)
    .max(128)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  multipart: z
    .boolean()
    .nullish()
    .transform((v): boolean | undefined => v ?? undefined)
});

export const uploadCompleteSchema = z.object({
  objectId: z.string().trim().min(4).max(128),
  reservationId: z.string().trim().min(4).max(128),
  multipartUploadId: z.string().trim().min(1).max(256).nullable().optional(),
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().positive().max(10000),
        etag: z.string().trim().min(1).max(256)
      })
    )
    .nullish()
    .transform((v) => v ?? undefined)
});

export const createChatSchema = z.object({
  type: z.enum(["DIRECT", "GROUP"]),
  participantIds: z.array(z.string().trim().min(4).max(128)).min(1).max(250),
  title: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  description: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v): string | undefined => v ?? undefined)
});

export const sendMessageSchema = z.object({
  contentType: z.enum(["TEXT", "IMAGE", "AUDIO", "VIDEO", "DOCUMENT", "SYSTEM"]),
  text: z
    .string()
    .max(10000)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  attachmentObjectId: z
    .string()
    .trim()
    .min(4)
    .max(128)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  replyToMessageId: z
    .string()
    .trim()
    .min(4)
    .max(128)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  forwardedFromMessageId: z
    .string()
    .trim()
    .min(4)
    .max(128)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  encryptedPayload: z
    .string()
    .max(32000)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  clientMessageId: z
    .string()
    .trim()
    .min(4)
    .max(128)
    .nullish()
    .transform((v): string | undefined => v ?? undefined)
});

export const editMessageSchema = z.object({
  text: z.string().min(1).max(10000)
});

export const createPostSchema = z.object({
  visibility: z.enum(["PUBLIC", "FOLLOWERS", "PRIVATE"]),
  caption: z.string().max(4000),
  mediaIds: z
    .array(z.string().trim().min(4).max(128))
    .max(10)
    .nullish()
    .transform((v): string[] | undefined => v ?? undefined),
  tags: z
    .array(z.string().trim().min(1).max(40))
    .max(20)
    .nullish()
    .transform((v): string[] | undefined => v ?? undefined)
});

export const createCommentSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  parentCommentId: z.string().trim().min(4).max(128).nullable().optional()
});

export const createStorySchema = z.object({
  mediaObjectId: z
    .string()
    .trim()
    .max(128)
    .nullish()
    .transform((v): string | undefined => (v && v.length > 0 ? v : undefined)),
  mediaKind: z.enum(["IMAGE", "VIDEO", "TEXT"]),
  caption: z
    .string()
    .max(500)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  visibility: z
    .enum(["PUBLIC", "FOLLOWERS"])
    .nullish()
    .transform((v): "PUBLIC" | "FOLLOWERS" | undefined => v ?? undefined)
});

export const createReportSchema = z.object({
  targetType: z.enum(["USER", "POST", "COMMENT", "MESSAGE", "STORY", "MEDIA"]),
  targetId: z.string().trim().min(4).max(128),
  reason: z.string().trim().min(3).max(120),
  details: z
    .string()
    .max(2000)
    .nullish()
    .transform((v): string | undefined => v ?? undefined)
});

export const startCallSchema = z.object({
  calleeIds: z.array(z.string().trim().min(4).max(128)).min(1).max(32),
  callType: z.enum(["AUDIO", "VIDEO"]),
  conversationId: z.string().trim().min(4).max(128).nullable().optional()
});

export const registerDeviceSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  platform: z.literal("android"),
  fcmToken: z.string().trim().min(10).max(512),
  appVersion: z.string().trim().min(1).max(32)
});

export const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{3,32}$/)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  bio: z
    .string()
    .max(500)
    .nullish()
    .transform((v): string | undefined => v ?? undefined),
  avatarObjectId: z.string().trim().min(4).max(128).nullable().optional(),
  privacy: z
    .object({
      profileVisibility: z
        .enum(["PUBLIC", "FOLLOWERS", "PRIVATE"])
        .nullish()
        .transform((v): "PUBLIC" | "FOLLOWERS" | "PRIVATE" | undefined => v ?? undefined),
      allowMessageFrom: z
        .enum(["EVERYONE", "FOLLOWERS", "NOBODY"])
        .nullish()
        .transform((v): "EVERYONE" | "FOLLOWERS" | "NOBODY" | undefined => v ?? undefined),
      showOnlineStatus: z
        .boolean()
        .nullish()
        .transform((v): boolean | undefined => v ?? undefined),
      showReadReceipts: z
        .boolean()
        .nullish()
        .transform((v): boolean | undefined => v ?? undefined),
      allowStoryReplies: z
        .boolean()
        .nullish()
        .transform((v): boolean | undefined => v ?? undefined)
    })
    .nullish()
    .transform((v) => v ?? undefined)
});
