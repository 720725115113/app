export interface PrivacySettings {
  profileVisibility: "PUBLIC" | "FOLLOWERS" | "PRIVATE";
  allowMessageFrom: "EVERYONE" | "FOLLOWERS" | "NOBODY";
  showOnlineStatus: boolean;
  showReadReceipts: boolean;
  allowStoryReplies: boolean;
}

export interface UserProfileData {
  userId: string;
  displayName: string;
  username: string;
  bio: string;
  avatarObjectId: string | null;
  emailHash: string | null;
  phoneHash: string | null;
  privacy: PrivacySettings;
  blockedUserIds: string[];
  followerCount: number;
  followingCount: number;
  storageUsedBytes: number;
  storageQuotaBytes: number;
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
}

export interface UserCredentialsData {
  userId: string;
  emailHash: string | null;
  phoneHash: string | null;
  passwordHash: string;
  passwordAlgo: "argon2id" | "pbkdf2-sha256";
  recoveryCodeHashes: string[];
  failedLoginAttempts: number;
  lockedUntil: string | null;
  tokenVersion: number;
}

export interface SessionData {
  sessionId: string;
  userId: string;
  deviceId: string;
  deviceName: string;
  refreshTokenHash: string;
  ipAddressHash: string;
  userAgent: string;
  expiresAt: string;
  revokedAt: string | null;
  lastActiveAt: string;
}

export interface DeviceRecordData {
  deviceId: string;
  userId: string;
  platform: "android";
  fcmToken: string | null;
  appVersion: string;
  lastSeenAt: string;
}

export interface RegisterRequest {
  displayName: string;
  email?: string;
  phone?: string;
  password: string;
  deviceId: string;
  deviceName?: string;
}

export interface LoginEmailRequest {
  email: string;
  password: string;
  deviceId: string;
  deviceName?: string;
}

export interface LoginPhoneRequest {
  phone: string;
  password: string;
  deviceId: string;
  deviceName?: string;
}

export interface RefreshTokenRequest {
  refreshToken: string;
  deviceId: string;
}

export interface PasswordChangeRequest {
  currentPassword: string;
  newPassword: string;
}

export interface PasswordResetRequest {
  identifier: string;
  identifierType: "email" | "phone";
  recoveryCode: string;
  newPassword: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  tokenType: "Bearer";
}

export interface AuthResponse {
  user: UserProfileData;
  tokens: AuthTokens;
  sessionId: string;
  /** Returned only on initial registration so the user can store offline recovery codes. */
  recoveryCodes?: string[];
}
