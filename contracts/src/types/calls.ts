export type CallType = "AUDIO" | "VIDEO";

export type CallStatus =
  | "RINGING"
  | "ACTIVE"
  | "ENDED"
  | "MISSED"
  | "REJECTED";

export interface IceServerConfig {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface CallSessionData {
  callId: string;
  callerId: string;
  calleeIds: string[];
  conversationId: string | null;
  callType: CallType;
  status: CallStatus;
  activeParticipantIds: string[];
  sfuRoomId: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number;
}

export interface StartCallRequest {
  calleeIds: string[];
  callType: CallType;
  conversationId?: string | null;
}

export interface StartCallResponse {
  call: CallSessionData;
  iceServers: IceServerConfig[];
  signalingUrl: string;
}
