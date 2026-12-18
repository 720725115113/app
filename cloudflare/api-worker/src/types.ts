import type { StorageEngine } from "@superapp/storage-engine";

export interface WorkerEnv {
  APP_ENV?: string;
  MAX_BUCKET_GB?: string;
  ACCESS_TOKEN_TTL_SECONDS?: string;
  REFRESH_TOKEN_TTL_SECONDS?: string;
  PUBLIC_API_BASE_URL?: string;
  ADMIN_SECRET?: string;
  R2_PRIMARY_ACCOUNT_ID?: string;
  R2_PRIMARY_BUCKET_NAME?: string;
  JWT_SECRET: string;
  TURN_SERVER_URL?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
  [key: string]: unknown;
}

export interface RequestContext {
  request: Request;
  url: URL;
  requestId: string;
  env: WorkerEnv;
  engine: StorageEngine;
  userId: string | null;
  sessionId: string | null;
  params: Record<string, string>;
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "HttpError";
  }
}
