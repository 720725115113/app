import type { SessionData, UserCredentialsData } from "@superapp/contracts";
import { ObjectManager } from "@superapp/storage-engine";
import { HttpError, type RequestContext } from "../types.js";
import { verifyJwt } from "../services/securityService.js";

export async function requireAuth(
  ctx: RequestContext
): Promise<{ userId: string; sessionId: string; tokenVersion: number }> {
  const authHeader = ctx.request.headers.get("authorization");
  const tokenParam = ctx.url.searchParams.get("token");
  const rawToken =
    authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : tokenParam;

  if (!rawToken) {
    throw new HttpError(401, "UNAUTHORIZED", "Missing Bearer access token");
  }

  const claims = await verifyJwt(rawToken, ctx.env.JWT_SECRET);
  if (!claims) {
    throw new HttpError(401, "INVALID_TOKEN", "Access token is invalid or expired");
  }

  // Verify session has not been revoked and tokenVersion matches
  const sessionKey = ObjectManager.buildKey("identity", "sessions", `${claims.sid}.json`);
  const sessionRec = await ctx.engine.objectManager.getJson<SessionData>(sessionKey);
  if (!sessionRec || sessionRec.envelope.data.revokedAt !== null) {
    throw new HttpError(401, "SESSION_REVOKED", "Session has been revoked");
  }

  const credKey = ObjectManager.buildKey("identity", "credentials", `${claims.sub}.json`);
  const credRec = await ctx.engine.objectManager.getJson<UserCredentialsData>(credKey);
  if (!credRec || credRec.envelope.data.tokenVersion !== claims.tv) {
    throw new HttpError(401, "SESSION_INVALIDATED", "Credentials updated; please sign in again");
  }

  ctx.userId = claims.sub;
  ctx.sessionId = claims.sid;
  return { userId: claims.sub, sessionId: claims.sid, tokenVersion: credRec.envelope.data.tokenVersion };
}
