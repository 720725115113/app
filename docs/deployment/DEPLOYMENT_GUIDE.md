# Complete Usage & Deployment Guide (Super App)

## 1. Prerequisites
- **Node.js 20+** and **npm**
- **Cloudflare Account(s)** with **R2 enabled** (1 or more accounts/buckets; each bucket defaults to a `9 GB` logical quota with automatic overflow)
- **Android Studio (Ladybug+)** / **JDK 17** for building and running the Android app

---

## 2. Zero-Manual Setup via Cloudflare Workers Web Page (Recommended)
You can connect multiple R2 buckets from different Cloudflare accounts, set per-bucket quotas, and test automatic overflow directly on your deployed Worker webpage (`https://<your-worker>.workers.dev/` or `/admin`) without running manual CLI scripts:
1. Deploy `cloudflare/api-worker` (via GitHub Actions, Cloudflare Workers Git integration, or `npx wrangler deploy`).
2. In the **Cloudflare Dashboard → Workers & Pages → your worker → Settings**:
   - Under **Variables and Secrets**, add `JWT_SECRET` and `ADMIN_SECRET` (random 32+ char strings).
   - Under **Bindings → Add → R2 bucket**, bind your primary R2 bucket as `R2_PRIMARY` (or set `R2_1_ACCOUNT_ID`, `R2_1_BUCKET_NAME`, `R2_1_ACCESS_KEY_ID`, `R2_1_SECRET_ACCESS_KEY` in Variables and Secrets).
3. Open `https://<your-worker>.workers.dev/` in your browser, enter `ADMIN_SECRET`, and:
   - Add external R2 buckets from **any other Cloudflare accounts** (`Account ID`, `Bucket Name`, `Access Key ID`, `Secret Access Key`).
   - Set **each bucket's quota** (in `GB` or `MB`) and **priority**.
   - Credentials are encrypted at rest with **AES-256-GCM** inside `app/system/accounts/registry.enc.json` in your primary R2 bucket.
   - Use **Test All Health** and **Upload Test Object Now** on the same webpage to verify automatic overflow when Bucket 1 fills up!

---

## 3. Create External Cloudflare R2 API Keys (for Additional Accounts)
For each additional Cloudflare R2 account (`2 .. N`):
1. Log in to the Cloudflare Dashboard → **R2 Object Storage** → **Create bucket** (e.g., `superapp-r2-02`, ...).
2. Go to **Manage R2 API Tokens** → **Create API Token** with **Object Read & Write** permission.
3. Paste `Account ID`, `Bucket Name`, `Access Key ID`, `Secret Access Key`, and desired quota directly into the Worker's `/admin` webpage.

---

## 4. Install, Build & Run Automated Tests Locally
```bash
npm install
npm run build
npm run typecheck
npm test
```
All storage-engine, integration, security, and concurrent allocation contention tests run against `InMemoryR2Adapter` without touching live production R2 buckets.

---

## 5. Optional CLI Secrets & Deployment
If you prefer Wrangler CLI instead of the Workers Web Console, never commit R2 keys into Git or `wrangler.toml`. Push secrets via Wrangler:

```bash
cd cloudflare/api-worker
npx wrangler login

# JWT signing secret (use a 32+ character random string)
npx wrangler secret put JWT_SECRET
npx wrangler secret put ADMIN_SECRET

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

Update `PUBLIC_API_BASE_URL` in `wrangler.toml` and `cloudflare/api-worker/wrangler.toml` to your deployed `*.workers.dev` or custom API domain (currently `https://app.luminacloud3.workers.dev`).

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
1. Open `android/core/network/build.gradle.kts` and verify `API_BASE_URL` points to your deployed Cloudflare Worker URL (currently `"https://app.luminacloud3.workers.dev/"`, must end with `/`).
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
