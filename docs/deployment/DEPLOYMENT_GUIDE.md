# Complete Usage & Deployment Guide (Super App)

## 1. Prerequisites
- **Node.js 20+** and **npm**
- **Cloudflare Account(s)** with **R2 enabled** (1 or more accounts/buckets; each bucket defaults to a `9 GB` logical quota with automatic overflow)
- **Android Studio (Ladybug+)** / **JDK 17** for building and running the Android app

---

## 2. Create Cloudflare R2 Buckets & API Keys
For each Cloudflare R2 account (`1 .. N`):
1. Log in to the Cloudflare Dashboard → **R2 Object Storage** → **Create bucket** (e.g., `superapp-r2-01`, `superapp-r2-02`, ...).
2. Go to **Manage R2 API Tokens** → **Create API Token** with **Object Read & Write** permission for your bucket(s).
3. Save:
   - **Account ID** (`R2_1_ACCOUNT_ID`)
   - **Bucket Name** (`R2_1_BUCKET_NAME`)
   - **Access Key ID** (`R2_1_ACCESS_KEY_ID`)
   - **Secret Access Key** (`R2_1_SECRET_ACCESS_KEY`)

---

## 3. Install, Build & Run Automated Tests Locally
```bash
npm install
npm run build
npm run typecheck
npm test
```
All storage-engine, integration, security, and concurrent allocation contention tests run against `InMemoryR2Adapter` without touching live production R2 buckets.

---

## 4. Configure Secrets & Deploy Cloudflare Workers
Never commit R2 keys into Git or `wrangler.toml`. Push secrets via Wrangler:

```bash
cd cloudflare/api-worker
npx wrangler login

# JWT signing secret (use a 32+ character random string)
npx wrangler secret put JWT_SECRET

# R2 Account 1
npx wrangler secret put R2_1_ACCOUNT_ID
npx wrangler secret put R2_1_BUCKET_NAME
npx wrangler secret put R2_1_ACCESS_KEY_ID
npx wrangler secret put R2_1_SECRET_ACCESS_KEY

# R2 Account 2 (repeat for 3..N)
npx wrangler secret put R2_2_ACCOUNT_ID
npx wrangler secret put R2_2_BUCKET_NAME
npx wrangler secret put R2_2_ACCESS_KEY_ID
npx wrangler secret put R2_2_SECRET_ACCESS_KEY
```

Deploy the Workers:
```bash
# 1. API Worker (REST + Auth + Media Range/HLS + Drive + Chat + Social + Stories + Calls)
cd cloudflare/api-worker
npx wrangler deploy --env production

# 2. Realtime WebSocket Worker (live chat, typing, WebRTC signaling)
cd ../realtime-worker
npx wrangler secret put JWT_SECRET
# (Also put the same R2_1_* ... R2_N_* secrets)
npx wrangler deploy
```

Update `PUBLIC_API_BASE_URL` in `cloudflare/api-worker/wrangler.toml` to your deployed `*.workers.dev` or custom API domain (e.g. `https://api.yourdomain.com`).

---

## 5. Initialize & Verify Multi-R2 Storage
Export your `R2_1_* ... R2_N_*` env variables (see `infrastructure/secrets/secrets.example.env`) and run:
```bash
npx tsx scripts/create-buckets.ts
npm run verify:storage
```
To reconcile usage or detect orphaned objects anytime:
```bash
npm run reconcile:storage
```
To snapshot critical JSON namespaces to a backup R2 bucket:
```bash
BACKUP_ACCOUNT_ID=... BACKUP_BUCKET_NAME=... npm run backup:storage
```

---

## 6. Build & Run the Android App
1. Open `android/core/network/build.gradle.kts` and replace `"https://api.yourdomain.com/"` in `API_BASE_URL` with your deployed Cloudflare Worker URL (must end with `/`).
2. Open the `android/` directory in **Android Studio**, let Gradle sync, and click **Run** on an Android device or emulator (API 26+), OR build via CLI:
   ```bash
   cd android
   gradle testDebugUnitTest assembleDebug
   ```
   The debug APK will be generated at `android/app/build/outputs/apk/debug/app-debug.apk`.
3. For GitHub Actions CI/CD, push to `main`:
   - `backend-ci.yml` runs build + typecheck + Vitest tests.
   - `android-ci.yml` builds the debug APK and runs unit tests.
   - `deploy-staging.yml` deploys to staging automatically.
   - `deploy-production.yml` deploys to production after manual environment approval and builds the release `.aab`.

---

## 7. How to Use All Features in the App
1. **Register / Sign In**: Open the app → Register using Email or E.164 Mobile (`+91...`) + Password (no OTP required). Save the 8 offline recovery codes shown so you can reset your password anytime.
2. **Cloud Drive & Automatic 9 GB R2 Bucket Switching**: Open **Cloud Drive** → upload files. The backend automatically reserves capacity, uploads directly to R2 via presigned URLs, and overflows to Account 2..N when Bucket 1 hits 9 GB. Use Trash / Restore / Share Link from each file card.
3. **Chat & Groups**: Open **Chat & Messaging** for 1:1 chats, or **Groups** to create groups and join via invite codes.
4. **Video & Music Streaming**: Open **Video Streaming** or **Music Player** and enter a Media Object ID to stream via Direct HTTP Range (`206`) or HLS, with background playback and lock-screen controls.
5. **Social Feed & 24h Stories**: Open **Social Feed** to post, like, and bookmark; open **Stories** to view 24-hour expiring stories (auto-cleaned hourly by Worker Cron Triggers).
6. **Voice/Video Calls & Notifications**: Use **Voice & Video Calls** for WebRTC audio/video calls, **Notifications** for your inbox, **Profile** for user info, and **Storage & Settings** to inspect multi-R2 bucket health, manage active sessions, sign out, or delete your account.
