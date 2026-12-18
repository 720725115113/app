# Deployment Guide

1. Install dependencies at repo root: `npm install`
2. Configure Cloudflare Worker secrets (never commit):
   - `npx wrangler secret put JWT_SECRET`
   - `npx wrangler secret put R2_1_ACCOUNT_ID`
   - `npx wrangler secret put R2_1_BUCKET_NAME`
   - `npx wrangler secret put R2_1_ACCESS_KEY_ID`
   - `npx wrangler secret put R2_1_SECRET_ACCESS_KEY`
   - Repeat `R2_2_* ... R2_N_*` for additional accounts.
3. Initialize bucket manifests: `npx tsx scripts/create-buckets.ts`
4. Run full verification suite: `npm run build && npm test`
5. Deploy via `npx wrangler deploy` or GitHub Actions (`deploy-staging.yml` -> approval -> `deploy-production.yml`).
