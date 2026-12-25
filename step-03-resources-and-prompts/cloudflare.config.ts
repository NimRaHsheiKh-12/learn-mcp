import { defineConfig, bindings } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "learn-mcp-step-03",
    entrypoint,
    compatibilityDate: "2026-12-23",
    env: {
      NOTES: bindings.kv({ id: "8c60ac679982480ab26d98a09772d735" }),
    },
  },
});
