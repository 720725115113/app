# Environments Overview

- **Development**: Local `wrangler dev` + `.dev.vars` or Vitest `InMemoryR2Adapter` for automated storage & API testing.
- **Staging**: Separate Cloudflare R2 buckets (`--env staging`), used by `deploy-staging.yml` for integration testing before production release.
- **Production**: Public application (`--env production`), guarded by manual approval in GitHub Actions `production` environment.
