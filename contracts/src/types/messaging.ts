export type ConversationType = "DIRECT" | "GROUP";

export type ParticipantRole = "OWNER" | "ADMIN" | "MEMBER";

export type MessageStatus =
  | "SENDING"
  | "STORED"
  | "DELIVERED"
  | "READ"
  | "FAILED";

export type MessageContentType =
  | "TEXT"
  | "IMAGE"
  | "AUDIO"
  | "VIDEO"
  | "DOCUMENT"
  | "SYSTEM";

export interface ConversationData {
  conversationId: string;
  type: ConversationType;
  title: string | null;
  description: string | null;
  avatarObjectId: string | null;
  createdBy: string;
  participantIds: string[];
  pinnedMessageIds: string[];
  inviteCode: string | null;
  lastMessageId: string | null;
  lastMessageAt: string | null;
  messageSequence: number;
}

export interface ParticipantData {
  conversationId: string;
  userId: string;
  role: ParticipantRole;
  joinedAt: string;
  mutedUntil: string | null;
  lastReadSequence: number;
}

export interface ChatMessageData {
  messageId: string;
  conversationId: string;
  sequence: number;
  senderId: string;
  contentType: MessageContentType;
  text: string | null;
  attachmentObjectId: string | null;
  replyToMessageId: string | null;
  forwardedFromMessageId: string | null;
  editedAt: string | null;
  deletedForAllAt: string | null;
  status: MessageStatus;
  encryptedPayload?: string | null;
  reactions?: Record<string, string[]>;
  createdAt: string;
}

export interface MessageReceiptData {
  messageId: string;
  conversationId: string;
  userId: string;
  deliveredAt: string | null;
  readAt: string | null;
}

export interface CreateChatRequest {
  type: ConversationType;
  participantIds: string[];
  title?: string;
  description?: string;
}

export interface SendMessageRequest {
  contentType: MessageContentType;
  text?: string;
  attachmentObjectId?: string;
  replyToMessageId?: string;
  forwardedFromMessageId?: string;
  encryptedPayload?: string;
  clientMessageId?: string;
}

export interface EditMessageRequest {
  text: string;
}

export type RealtimeWsEvent =
  | {
      type: "message.created";
      conversationId: string;
      message: ChatMessageData;
    }
  | {
      type: "message.updated";
      conversationId: string;
      messageId: string;
      text: string | null;
      editedAt: string | null;
      deletedForAllAt: string | null;
    }
  | {
      type: "message.receipt";
      conversationId: string;
      messageId: string;
      userId: string;
      status: "DELIVERED" | "READ";
      timestamp: string;
    }
  | {
      type: "typing";
      conversationId: string;
      userId: string;
      isTyping: boolean;
    }
  | {
      type: "presence";
      userId: string;
      online: boolean;
      lastSeenAt: string;
    }
  | {
      type: "call.signal";
      callId: string;
      fromUserId: string;
      toUserId: string;
      signalType: "offer" | "answer" | "ice-candidate" | "hangup";
      payload: Record<string, unknown>;
    };
