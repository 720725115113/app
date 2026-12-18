param(
  [ValidateSet("staging", "production")]
  [string]$Environment = "staging"
)

$ErrorActionPreference = "Stop"

Write-Host "Building monorepo workspaces..."
npm run build

Write-Host "Running storage and integration tests..."
npm test

Write-Host "Deploying API Worker to $Environment..."
Push-Location "cloudflare/api-worker"
npx wrangler deploy --env $Environment
Pop-Location
