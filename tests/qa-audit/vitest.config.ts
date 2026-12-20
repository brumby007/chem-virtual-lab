import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["tests/qa-audit/**/*.test.ts"],
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
