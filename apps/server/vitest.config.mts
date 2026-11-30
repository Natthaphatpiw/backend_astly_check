import { defineConfig } from "vitest/config";

// Unit tests cover the code that needs neither Next nor a database: lib/ and the report view.
export default defineConfig({
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts", "components/**/*.test.tsx"],
  },
});
