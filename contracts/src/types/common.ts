/**
 * Standard API response wrapper used by all Super App Workers.
 */
export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  error: ApiError | null;
  request_id: string;
}

/**
 * Required envelope for mutable JSON records stored in R2.
 */
export interface JsonRecordEnvelope<T> {
  id: string;
  schema_version: number;
  created_at: string;
  updated_at: string;
  revision: number;
  data: T;
}

export interface PaginationCursor {
  shard: number;
  offset: number;
  lastId?: string;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export type AppNamespace =
  | "system"
  | "identity"
  | "messaging"
  | "community"
  | "stories"
  | "media"
  | "calls"
  | "notifications"
  | "operations"
  | "backups";
