# Security & Compliance Checklist

- **Authentication**: Email & mobile E.164 registration (no OTP), atomic uniqueness via `If-None-Match: *` on hashed email/phone index keys, PBKDF2-SHA256 / Argon2id-abstracted password hashing, account lockout after 5 failed attempts, single-use offline recovery codes for password reset.
- **Sessions**: Short-lived HS256 JWT access tokens (`900s`) + rotating refresh tokens hashed in R2 + token reuse detection + `logout-all` tokenVersion bump.
- **Storage Security**: Private R2 buckets, zero R2 keys in Android APK, temporary SigV4 presigned URLs, size & SHA-256 verification.
- **Android Keystore**: `EncryptedSessionStore` (`AES256_GCM`) + `allowBackup="false"` + `usesCleartextTraffic="false"`.
- **Moderation & Legal**: User blocking, content reporting (`/v1/reports`), full account & media deletion (`DELETE /v1/users/me`), copyright & Play Store UGC compliance hooks.
