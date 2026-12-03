import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 15_000,
    globalSetup: ["./test/temp-root.ts"],
    coverage: {
      include: ["src/**/*.ts"],
      exclude: ["src/cli/index.ts"],
    },
  },
});
