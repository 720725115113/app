# Super App — Database-Free Android + Cloudflare R2 Monorepo

A modular **Android Super App** (Kotlin, Jetpack Compose, Hilt, Media3, WebRTC) backed by **Cloudflare Workers** and a custom **Multi-Account Cloudflare R2 JSON + Media Storage Engine** — with **zero SQL/NoSQL databases**, **no D1/Firebase/Supabase DB**, and **no VPS**.

## Monorepo Layout
- `contracts/`: Shared TypeScript contracts, Zod validation schemas, WebCrypto hashing, JSON record envelopes, and pagination cursors.
- `cloudflare/storage-engine/`: Multi-account R2 S3 SigV4 client, 9 GB logical quota & overflow router, ETag CAS reservation ledger, sharded index manager, saga upload manager, and recovery/reconciliation engine.
- `cloudflare/api-worker/`: Versioned `/v1` REST APIs for Auth, Users, Storage, Cloud Drive, Direct/HLS Media Streaming, Chat, Groups, Social Feed, Stories (24h Cron purge), Calls, and Notifications.
- `cloudflare/auth-worker/`, `cloudflare/realtime-worker/`, `cloudflare/media-worker/`: Optional split Worker boundaries for authentication, WebSocket realtime + WebRTC signaling, and media transcoding webhooks.
- `android/`: Modular Clean Architecture Android app (`core:*` + 14 `feature:*` modules + `app`).
- `scripts/`: Operations scripts (`create-buckets.ts`, `verify-storage.ts`, `reconcile-storage.ts`, `backup.ts`, `restore.ts`).
- `tests/`: Integration, security, and concurrent allocation contention Vitest suites.
- `infrastructure/` & `.github/workflows/`: Secret templates, deployment scripts, and CI/CD pipelines (`android-ci.yml`, `backend-ci.yml`, `deploy-staging.yml`, `deploy-production.yml`, `security-scan.yml`).
- `docs/`: Architecture, storage engine, API, security, Android, deployment, and troubleshooting guides.

## Quick Start (Backend & Storage Engine)
```bash
npm install
npm run build
npm test
```

## Quick Start (Android)
Open `android/` in Android Studio or run:
```bash
cd android
gradle testDebugUnitTest assembleDebug
```
