# System Architecture — Database-Free Android Super App

## Architectural Principle
- **Cloudflare R2 (Multi-Account)**: Sole persistent data store for JSON records, indexes, manifests, reservations, videos, music, images, documents, and backup snapshots.
- **Cloudflare Workers**: Stateless application, authentication, media range/HLS proxy, WebSocket realtime relay, and storage routing engine.
- **Android App (Kotlin + Jetpack Compose + Hilt + Media3 + WebRTC)**: Modular Clean Architecture client communicating exclusively via versioned `/v1` APIs and short-lived presigned R2 URLs.

## Hard Constraints Honored
- No Cloudflare D1, Firebase DB, Supabase DB, SQL/NoSQL database, or VPS.
- No hardcoded R2 credentials in Android APKs or Git.
- All persistent application state recoverable from R2 objects, manifests, and snapshots.

## Known Trade-offs
- **Stateless WebSockets**: Without Cloudflare Durable Objects, `realtime-worker` fans out live events within the connected isolate while persisting every chat message to R2 before confirming `STORED`.
- **Eventual Consistency / CAS Contention**: Conditional writes (`If-Match` / `If-None-Match`) + saga reservation ledgers prevent bucket over-allocation and duplicate email/phone registrations without a traditional database.
