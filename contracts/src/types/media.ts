export type PlaybackMode = "DIRECT_RANGE" | "HLS";

export type TranscodeStatus =
  | "NONE"
  | "QUEUED"
  | "PROCESSING"
  | "READY"
  | "FAILED";

export interface HlsVariant {
  resolution: "360p" | "480p" | "720p" | "1080p";
  bandwidthBps: number;
  playlistKey: string;
}

export interface MediaRecordData {
  mediaId: string;
  ownerId: string;
  objectId: string;
  accountId: string;
  bucketName: string;
  objectKey: string;
  mediaKind: "VIDEO" | "MUSIC" | "IMAGE" | "DOCUMENT";
  title: string;
  description: string | null;
  artist: string | null;
  album: string | null;
  durationSeconds: number | null;
  mimeType: string;
  sizeBytes: number;
  thumbnailObjectKey: string | null;
  playbackMode: PlaybackMode;
  hlsMasterKey: string | null;
  hlsVariants: HlsVariant[];
  transcodeStatus: TranscodeStatus;
  visibility: "PUBLIC" | "FOLLOWERS" | "PRIVATE";
  viewCount: number;
}

export interface PlaylistData {
  playlistId: string;
  ownerId: string;
  title: string;
  mediaKind: "VIDEO" | "MUSIC";
  mediaIds: string[];
  isFavorites: boolean;
}

export interface WatchProgressData {
  userId: string;
  mediaId: string;
  positionMs: number;
  durationMs: number;
  completed: boolean;
  updatedAt: string;
}

export interface StreamAuthorizationResponse {
  mediaId: string;
  playbackMode: PlaybackMode;
  directUrl: string | null;
  hlsMasterUrl: string | null;
  supportsRange: boolean;
  expiresAt: string;
}
