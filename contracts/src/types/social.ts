export type PostVisibility = "PUBLIC" | "FOLLOWERS" | "PRIVATE";

export interface PostData {
  postId: string;
  authorId: string;
  visibility: PostVisibility;
  caption: string;
  mediaIds: string[];
  likeCount: number;
  commentCount: number;
  shareCount: number;
  bookmarkCount: number;
  tags: string[];
  deletedAt: string | null;
}

export interface CommentData {
  commentId: string;
  postId: string;
  authorId: string;
  text: string;
  parentCommentId: string | null;
  deletedAt: string | null;
}

export interface ReactionData {
  targetId: string;
  targetType: "POST" | "COMMENT" | "STORY";
  userId: string;
  emoji: string;
}

export interface FollowEdgeData {
  followerId: string;
  followeeId: string;
  createdAt: string;
}

export interface StoryData {
  storyId: string;
  authorId: string;
  mediaObjectId: string;
  mediaKind: "IMAGE" | "VIDEO" | "TEXT";
  caption: string | null;
  visibility: "PUBLIC" | "FOLLOWERS";
  expiresAt: string;
  viewerCount: number;
  deletedAt: string | null;
}

export interface StoryViewerData {
  storyId: string;
  viewerId: string;
  viewedAt: string;
}

export interface ContentReportData {
  reportId: string;
  reporterId: string;
  targetType: "USER" | "POST" | "COMMENT" | "MESSAGE" | "STORY" | "MEDIA";
  targetId: string;
  reason: string;
  details: string | null;
  status: "OPEN" | "REVIEWED" | "ACTIONED" | "DISMISSED";
}

export interface CreatePostRequest {
  visibility: PostVisibility;
  caption: string;
  mediaIds?: string[];
  tags?: string[];
}

export interface CreateCommentRequest {
  text: string;
  parentCommentId?: string | null;
}

export interface CreateStoryRequest {
  mediaObjectId?: string;
  mediaKind: "IMAGE" | "VIDEO" | "TEXT";
  caption?: string;
  visibility?: "PUBLIC" | "FOLLOWERS";
}

export interface CreateReportRequest {
  targetType: ContentReportData["targetType"];
  targetId: string;
  reason: string;
  details?: string;
}
