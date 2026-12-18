import type { ApiResponse } from "@superapp/contracts";
import { ZodError } from "zod";
import { HttpError } from "../types.js";
import { QuotaExceededError, StoragePreconditionError } from "@superapp/storage-engine";

export function jsonSuccess<T>(
  data: T,
  requestId: string,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  const payload: ApiResponse<T> = {
    success: true,
    data,
    error: null,
    request_id: requestId
  };
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-request-id": requestId,
      ...extraHeaders
    }
  });
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  requestId: string,
  details?: Record<string, unknown>
): Response {
  const payload: ApiResponse<null> = {
    success: false,
    data: null,
    error: { code, message, details },
    request_id: requestId
  };
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-request-id": requestId
    }
  });
}

export function mapErrorToResponse(err: unknown, requestId: string): Response {
  if (err instanceof HttpError) {
    return jsonError(err.status, err.code, err.message, requestId, err.details);
  }
  if (err instanceof ZodError) {
    return jsonError(400, "VALIDATION_ERROR", "Invalid request payload", requestId, {
      issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message }))
    });
  }
  if (err instanceof QuotaExceededError) {
    return jsonError(507, "QUOTA_EXCEEDED", err.message, requestId);
  }
  if (err instanceof StoragePreconditionError) {
    return jsonError(409, "CONFLICT", err.message, requestId);
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  return jsonError(500, "INTERNAL_ERROR", message, requestId);
}

export function withCors(response: Response): Response {
  if (response.status === 101) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
  headers.set(
    "access-control-allow-headers",
    "authorization,content-type,range,x-idempotency-key,x-admin-secret"
  );
  headers.set("access-control-expose-headers", "content-range,accept-ranges,content-length,x-request-id,etag");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
