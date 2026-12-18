import {
  generateId,
  generateRecoveryCodes,
  hashEmail,
  hashPhone,
  sha256Hex,
  type AuthResponse,
  type LoginEmailRequest,
  type LoginPhoneRequest,
  type PasswordChangeRequest,
  type PasswordResetRequest,
  type RefreshTokenRequest,
  type RegisterRequest,
  type SessionData,
  type UserCredentialsData,
  type UserProfileData
} from "@superapp/contracts";
import {
  BYTES_PER_GB,
  IndexManager,
  ObjectManager,
  StoragePreconditionError,
  type StorageEngine
} from "@superapp/storage-engine";
import { HttpError } from "../types.js";
import {
  generateOpaqueToken,
  signJwt,
  WorkersPasswordHasher
} from "./securityService.js";

interface IdentifierIndexEntry {
  userId: string;
  createdAt: string;
}

const DEFAULT_USER_QUOTA_BYTES = 15 * BYTES_PER_GB;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

export class AuthService {
  private readonly hasher = new WorkersPasswordHasher();

  constructor(
    private readonly engine: StorageEngine,
    private readonly jwtSecret: string,
    private readonly accessTtlSeconds = 900,
    private readonly refreshTtlSeconds = 2592000
  ) {}

  static profileKey(userId: string): string {
    return ObjectManager.buildKey("identity", "profiles", `${userId}.json`);
  }

  static credentialsKey(userId: string): string {
    return ObjectManager.buildKey("identity", "credentials", `${userId}.json`);
  }

  static sessionKey(sessionId: string): string {
    return ObjectManager.buildKey("identity", "sessions", `${sessionId}.json`);
  }

  static refreshLookupKey(refreshHash: string): string {
    return ObjectManager.buildKey("identity", "sessions", "by-refresh", `${refreshHash}.json`);
  }

  private async issueSession(
    user: UserProfileData,
    tokenVersion: number,
    deviceId: string,
    deviceName: string,
    ipAddress: string,
    userAgent: string
  ): Promise<{ sessionId: string; accessToken: string; refreshToken: string }> {
    const sessionId = generateId("ses");
    const refreshToken = generateOpaqueToken(36);
    const refreshTokenHash = await sha256Hex(refreshToken);
    const ipAddressHash = await sha256Hex(ipAddress);
    const expiresAt = new Date(Date.now() + this.refreshTtlSeconds * 1000).toISOString();

    const session: SessionData = {
      sessionId,
      userId: user.userId,
      deviceId,
      deviceName,
      refreshTokenHash,
      ipAddressHash,
      userAgent,
      expiresAt,
      revokedAt: null,
      lastActiveAt: new Date().toISOString()
    };

    await this.engine.objectManager.putJson(
      AuthService.sessionKey(sessionId),
      sessionId,
      session,
      { ifNoneMatch: "*" }
    );
    await this.engine.objectManager.putJson(
      AuthService.refreshLookupKey(refreshTokenHash),
      refreshTokenHash,
      { sessionId, userId: user.userId }
    );

    await this.engine.indexManager.appendToShardedIndex(
      `sessions/by-user/${user.userId}`,
      {
        id: sessionId,
        key: AuthService.sessionKey(sessionId),
        createdAt: new Date().toISOString()
      }
    );

    const accessToken = await signJwt(
      { sub: user.userId, sid: sessionId, tv: tokenVersion, type: "access" },
      this.jwtSecret,
      this.accessTtlSeconds
    );

    return { sessionId, accessToken, refreshToken };
  }

  async register(
    req: RegisterRequest,
    ipAddress: string,
    userAgent: string
  ): Promise<AuthResponse> {
    const userId = generateId("usr");
    const emailHash = req.email ? await hashEmail(req.email) : null;
    const phoneHash = req.phone ? await hashPhone(req.phone) : null;

    // Atomically reserve unique email & phone index keys using If-None-Match: *
    if (emailHash) {
      try {
        await this.engine.objectManager.putJson(
          IndexManager.emailIndexKey(emailHash),
          emailHash,
          { userId, createdAt: new Date().toISOString() } satisfies IdentifierIndexEntry,
          { ifNoneMatch: "*" }
        );
      } catch (err) {
        if (err instanceof StoragePreconditionError) {
          throw new HttpError(409, "EMAIL_EXISTS", "An account with this email already exists");
        }
        throw err;
      }
    }

    if (phoneHash) {
      try {
        await this.engine.objectManager.putJson(
          IndexManager.phoneIndexKey(phoneHash),
          phoneHash,
          { userId, createdAt: new Date().toISOString() } satisfies IdentifierIndexEntry,
          { ifNoneMatch: "*" }
        );
      } catch (err) {
        if (emailHash) {
          await this.engine.objectManager.deleteKey(IndexManager.emailIndexKey(emailHash));
        }
        if (err instanceof StoragePreconditionError) {
          throw new HttpError(409, "PHONE_EXISTS", "An account with this phone number already exists");
        }
        throw err;
      }
    }

    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryCodeHashes = await Promise.all(recoveryCodes.map((c) => sha256Hex(c)));
    const passwordHash = await this.hasher.hash(req.password);

    const credentials: UserCredentialsData = {
      userId,
      emailHash,
      phoneHash,
      passwordHash,
      passwordAlgo: this.hasher.algorithm,
      recoveryCodeHashes,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: 1
    };

    const baseUsername = req.displayName
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "")
      .slice(0, 16) || "user";
    const username = `${baseUsername}_${userId.slice(-6)}`;

    const profile: UserProfileData = {
      userId,
      displayName: req.displayName,
      username,
      bio: "",
      avatarObjectId: null,
      emailHash,
      phoneHash,
      privacy: {
        profileVisibility: "PUBLIC",
        allowMessageFrom: "EVERYONE",
        showOnlineStatus: true,
        showReadReceipts: true,
        allowStoryReplies: true
      },
      blockedUserIds: [],
      followerCount: 0,
      followingCount: 0,
      storageUsedBytes: 0,
      storageQuotaBytes: DEFAULT_USER_QUOTA_BYTES,
      status: "ACTIVE"
    };

    await this.engine.objectManager.putJson(
      AuthService.credentialsKey(userId),
      userId,
      credentials,
      { ifNoneMatch: "*" }
    );
    await this.engine.objectManager.putJson(
      AuthService.profileKey(userId),
      userId,
      profile,
      { ifNoneMatch: "*" }
    );
    await this.engine.indexManager.appendToShardedIndex("users/directory", {
      id: userId,
      key: AuthService.profileKey(userId),
      createdAt: new Date().toISOString()
    });

    const issued = await this.issueSession(
      profile,
      credentials.tokenVersion,
      req.deviceId,
      req.deviceName ?? "Android Device",
      ipAddress,
      userAgent
    );

    return {
      user: profile,
      tokens: {
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
        expiresInSeconds: this.accessTtlSeconds,
        tokenType: "Bearer"
      },
      sessionId: issued.sessionId,
      recoveryCodes
    };
  }

  private async authenticateByUserId(
    userId: string,
    password: string,
    deviceId: string,
    deviceName: string,
    ipAddress: string,
    userAgent: string
  ): Promise<AuthResponse> {
    const credKey = AuthService.credentialsKey(userId);
    const credRec = await this.engine.objectManager.getJson<UserCredentialsData>(credKey);
    const profileRec = await this.engine.objectManager.getJson<UserProfileData>(
      AuthService.profileKey(userId)
    );

    if (!credRec || !profileRec || profileRec.envelope.data.status !== "ACTIVE") {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid login credentials");
    }

    const creds = credRec.envelope.data;
    if (creds.lockedUntil && new Date(creds.lockedUntil).getTime() > Date.now()) {
      throw new HttpError(423, "ACCOUNT_LOCKED", "Account temporarily locked due to failed logins", {
        lockedUntil: creds.lockedUntil
      });
    }

    const valid = await this.hasher.verify(password, creds.passwordHash);
    if (!valid) {
      await this.engine.objectManager.updateJsonCas<UserCredentialsData>(credKey, (cur) => {
        const nextAttempts = cur.failedLoginAttempts + 1;
        return {
          ...cur,
          failedLoginAttempts: nextAttempts,
          lockedUntil:
            nextAttempts >= MAX_FAILED_LOGINS
              ? new Date(Date.now() + LOCKOUT_MS).toISOString()
              : cur.lockedUntil
        };
      });
      throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid login credentials");
    }

    if (creds.failedLoginAttempts > 0 || creds.lockedUntil) {
      await this.engine.objectManager.updateJsonCas<UserCredentialsData>(credKey, (cur) => ({
        ...cur,
        failedLoginAttempts: 0,
        lockedUntil: null
      }));
    }

    const issued = await this.issueSession(
      profileRec.envelope.data,
      creds.tokenVersion,
      deviceId,
      deviceName,
      ipAddress,
      userAgent
    );

    return {
      user: profileRec.envelope.data,
      tokens: {
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
        expiresInSeconds: this.accessTtlSeconds,
        tokenType: "Bearer"
      },
      sessionId: issued.sessionId
    };
  }

  async loginWithEmail(
    req: LoginEmailRequest,
    ipAddress: string,
    userAgent: string
  ): Promise<AuthResponse> {
    const emailHash = await hashEmail(req.email);
    const idx = await this.engine.objectManager.getJson<IdentifierIndexEntry>(
      IndexManager.emailIndexKey(emailHash)
    );
    if (!idx) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }
    return this.authenticateByUserId(
      idx.envelope.data.userId,
      req.password,
      req.deviceId,
      req.deviceName ?? "Android Device",
      ipAddress,
      userAgent
    );
  }

  async loginWithPhone(
    req: LoginPhoneRequest,
    ipAddress: string,
    userAgent: string
  ): Promise<AuthResponse> {
    const phoneHash = await hashPhone(req.phone);
    const idx = await this.engine.objectManager.getJson<IdentifierIndexEntry>(
      IndexManager.phoneIndexKey(phoneHash)
    );
    if (!idx) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid phone or password");
    }
    return this.authenticateByUserId(
      idx.envelope.data.userId,
      req.password,
      req.deviceId,
      req.deviceName ?? "Android Device",
      ipAddress,
      userAgent
    );
  }

  async refreshSession(req: RefreshTokenRequest): Promise<AuthResponse> {
    const refreshHash = await sha256Hex(req.refreshToken);
    const lookup = await this.engine.objectManager.getJson<{ sessionId: string; userId: string }>(
      AuthService.refreshLookupKey(refreshHash)
    );
    if (!lookup) {
      throw new HttpError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid");
    }

    const sesKey = AuthService.sessionKey(lookup.envelope.data.sessionId);
    const sesRec = await this.engine.objectManager.getJson<SessionData>(sesKey);
    if (!sesRec) {
      throw new HttpError(401, "SESSION_NOT_FOUND", "Session does not exist");
    }

    const ses = sesRec.envelope.data;
    if (ses.revokedAt !== null || new Date(ses.expiresAt).getTime() <= Date.now()) {
      throw new HttpError(401, "SESSION_EXPIRED", "Session expired or revoked");
    }
    if (ses.deviceId !== req.deviceId || ses.refreshTokenHash !== refreshHash) {
      // Possible token reuse attack: revoke session immediately
      await this.logout(ses.sessionId);
      throw new HttpError(401, "TOKEN_REUSE_DETECTED", "Session revoked for security");
    }

    const newRefreshToken = generateOpaqueToken(36);
    const newRefreshHash = await sha256Hex(newRefreshToken);

    await this.engine.objectManager.deleteKey(AuthService.refreshLookupKey(refreshHash));
    await this.engine.objectManager.putJson(
      AuthService.refreshLookupKey(newRefreshHash),
      newRefreshHash,
      { sessionId: ses.sessionId, userId: ses.userId }
    );

    await this.engine.objectManager.updateJsonCas<SessionData>(sesKey, (cur) => ({
      ...cur,
      refreshTokenHash: newRefreshHash,
      lastActiveAt: new Date().toISOString()
    }));

    const credRec = await this.engine.objectManager.getJson<UserCredentialsData>(
      AuthService.credentialsKey(ses.userId)
    );
    const profileRec = await this.engine.objectManager.getJson<UserProfileData>(
      AuthService.profileKey(ses.userId)
    );
    if (!credRec || !profileRec) {
      throw new HttpError(401, "USER_NOT_FOUND", "User account not found");
    }

    const accessToken = await signJwt(
      {
        sub: ses.userId,
        sid: ses.sessionId,
        tv: credRec.envelope.data.tokenVersion,
        type: "access"
      },
      this.jwtSecret,
      this.accessTtlSeconds
    );

    return {
      user: profileRec.envelope.data,
      tokens: {
        accessToken,
        refreshToken: newRefreshToken,
        expiresInSeconds: this.accessTtlSeconds,
        tokenType: "Bearer"
      },
      sessionId: ses.sessionId
    };
  }

  async logout(sessionId: string): Promise<void> {
    const sesKey = AuthService.sessionKey(sessionId);
    const loaded = await this.engine.objectManager.getJson<SessionData>(sesKey);
    if (!loaded) return;
    await this.engine.objectManager.deleteKey(
      AuthService.refreshLookupKey(loaded.envelope.data.refreshTokenHash)
    );
    await this.engine.objectManager.updateJsonCas<SessionData>(sesKey, (cur) => ({
      ...cur,
      revokedAt: new Date().toISOString()
    }));
  }

  async logoutAll(userId: string): Promise<void> {
    await this.engine.objectManager.updateJsonCas<UserCredentialsData>(
      AuthService.credentialsKey(userId),
      (cur) => ({
        ...cur,
        tokenVersion: cur.tokenVersion + 1
      })
    );

    let cursor: string | null = null;
    do {
      const page = await this.engine.indexManager.paginateIndex(
        `sessions/by-user/${userId}`,
        100,
        cursor
      );
      for (const item of page.items) {
        await this.logout(item.id);
      }
      cursor = page.nextCursor;
    } while (cursor);
  }

  async changePassword(userId: string, req: PasswordChangeRequest): Promise<void> {
    const credKey = AuthService.credentialsKey(userId);
    const credRec = await this.engine.objectManager.getJson<UserCredentialsData>(credKey);
    if (!credRec) throw new HttpError(404, "USER_NOT_FOUND", "User not found");

    const valid = await this.hasher.verify(req.currentPassword, credRec.envelope.data.passwordHash);
    if (!valid) {
      throw new HttpError(401, "INVALID_PASSWORD", "Current password is incorrect");
    }

    const nextHash = await this.hasher.hash(req.newPassword);
    await this.engine.objectManager.updateJsonCas<UserCredentialsData>(credKey, (cur) => ({
      ...cur,
      passwordHash: nextHash,
      tokenVersion: cur.tokenVersion + 1
    }));
  }

  /**
   * Resets password using a single-use offline recovery code issued at registration.
   * Never allows resetting a password using only a phone number or email.
   */
  async resetPasswordWithRecoveryCode(req: PasswordResetRequest): Promise<void> {
    const indexKey =
      req.identifierType === "email"
        ? IndexManager.emailIndexKey(await hashEmail(req.identifier))
        : IndexManager.phoneIndexKey(await hashPhone(req.identifier));

    const idx = await this.engine.objectManager.getJson<IdentifierIndexEntry>(indexKey);
    if (!idx) {
      throw new HttpError(400, "INVALID_RECOVERY", "Invalid recovery identifier or code");
    }

    const credKey = AuthService.credentialsKey(idx.envelope.data.userId);
    const credRec = await this.engine.objectManager.getJson<UserCredentialsData>(credKey);
    if (!credRec) {
      throw new HttpError(400, "INVALID_RECOVERY", "Invalid recovery identifier or code");
    }

    const codeHash = await sha256Hex(req.recoveryCode.trim().toUpperCase());
    if (!credRec.envelope.data.recoveryCodeHashes.includes(codeHash)) {
      throw new HttpError(400, "INVALID_RECOVERY", "Invalid recovery identifier or code");
    }

    const nextHash = await this.hasher.hash(req.newPassword);
    await this.engine.objectManager.updateJsonCas<UserCredentialsData>(credKey, (cur) => ({
      ...cur,
      passwordHash: nextHash,
      recoveryCodeHashes: cur.recoveryCodeHashes.filter((h) => h !== codeHash),
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: cur.tokenVersion + 1
    }));
  }

  async deleteAccount(userId: string): Promise<void> {
    const profileRec = await this.engine.objectManager.getJson<UserProfileData>(
      AuthService.profileKey(userId)
    );
    if (!profileRec) return;

    const p = profileRec.envelope.data;
    if (p.emailHash) await this.engine.objectManager.deleteKey(IndexManager.emailIndexKey(p.emailHash));
    if (p.phoneHash) await this.engine.objectManager.deleteKey(IndexManager.phoneIndexKey(p.phoneHash));

    await this.logoutAll(userId);

    // Permanently delete all user-owned binary media/files from R2 buckets
    let cursor: string | null = null;
    do {
      const page = await this.engine.indexManager.paginateIndex(
        `media/by-owner/${userId}`,
        100,
        cursor
      );
      for (const item of page.items) {
        await this.engine.uploadManager.permanentDeleteObject(userId, item.id);
      }
      cursor = page.nextCursor;
    } while (cursor);

    await this.engine.objectManager.updateJsonCas<UserProfileData>(
      AuthService.profileKey(userId),
      (cur) => ({
        ...cur,
        displayName: "Deleted User",
        bio: "",
        avatarObjectId: null,
        emailHash: null,
        phoneHash: null,
        status: "DELETED"
      })
    );
  }
}
