# Troubleshooting Guide

- **Bucket marked `UNHEALTHY` or `FULL`**: Run `npm run verify:storage` to inspect health and capacity across all `R2_N_*` accounts.
- **Interrupted Uploads / Stale Reservations**: Run `npm run reconcile:storage` (or wait for the hourly Cron trigger `recoverExpiredReservations`).
- **409 `CONFLICT` on Registration**: Email or phone hash already exists (`If-None-Match: *`).
- **401 `SESSION_REVOKED`**: User logged out or rotated password; client should clear session and re-authenticate.
