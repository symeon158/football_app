import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Many tests play whole matches: on a busy computer that takes several times as long. (The limit is only there for what never ends.)
    testTimeout: 60_000,
  },
});
