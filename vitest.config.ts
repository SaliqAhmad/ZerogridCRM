import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests exercise server handlers directly, without Start rewriting them to
// transport RPCs or loading the application's deployment/build plugins.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["src/**/*.test.{ts,tsx}"] },
});
