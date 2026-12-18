import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@superapp/contracts": path.resolve(__dirname, "contracts/src/index.ts"),
      "@superapp/storage-engine": path.resolve(__dirname, "cloudflare/storage-engine/src/index.ts"),
      "@superapp/api-worker": path.resolve(__dirname, "cloudflare/api-worker/src/index.ts")
    }
  },
  test: {
    include: [
      "cloudflare/storage-engine/src/tests/**/*.test.ts",
      "tests/**/*.test.ts"
    ]
  }
});
