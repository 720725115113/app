import { HttpError } from "../types.js";

interface BucketCounter {
  count: number;
  resetAt: number;
}

const isolateBuckets = new Map<string, BucketCounter>();

/**
 * In-isolate sliding window rate limiter to mitigate burst abuse per IP/route.
 * Note: For strict global distributed enforcement in production, pair with
 * Cloudflare WAF Rate Limiting rules at the edge.
 */
export function enforceRateLimit(
  request: Request,
  bucketName: string,
  maxRequests: number,
  windowMs = 60_000
): void {
  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for") ??
    "local";
  const key = `${bucketName}:${ip}`;
  const now = Date.now();
  const entry = isolateBuckets.get(key);

  if (!entry || now >= entry.resetAt) {
    isolateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }

  if (entry.count >= maxRequests) {
    throw new HttpError(429, "RATE_LIMITED", "Too many requests; please retry shortly", {
      retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000)
    });
  }

  entry.count += 1;
}
